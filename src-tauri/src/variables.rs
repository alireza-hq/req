use std::collections::HashMap;

use crate::{http::HttpError, storage::valid_variable_name};

const DEPTH_LIMIT: usize = 16;
const EXPANSION_LIMIT: usize = 8 * 1024 * 1024;
const REFERENCE_LIMIT: usize = 4096;
pub const REDACTED: &str = "[redacted]";

pub enum Binding {
    Plain(String),
    Secret(String),
}

#[derive(Clone)]
pub struct Expanded {
    pub text: String,
    pub secret: bool,
}

pub struct Resolver<Read> {
    bindings: HashMap<String, Binding>,
    cached: HashMap<String, Expanded>,
    read: Read,
    preview: bool,
    remaining: usize,
    cache_remaining: usize,
    references: usize,
}

fn parts(value: &str) -> Result<Option<(&str, &str, &str)>, HttpError> {
    let Some((prefix, rest)) = value.split_once("{{") else {
        return Ok(None);
    };
    let (name, suffix) = rest.split_once("}}").ok_or(HttpError::InvalidVariable)?;
    let name = name.trim();
    if !valid_variable_name(name) {
        return Err(HttpError::InvalidVariable);
    }
    Ok(Some((prefix, name, suffix)))
}

pub fn template_only(value: &str) -> bool {
    let expression = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("Basic "))
        .unwrap_or(value);
    single_template(expression)
}

pub fn single_template(value: &str) -> bool {
    matches!(parts(value), Ok(Some(("", _, ""))))
}

pub fn valid_template_url(value: &str) -> bool {
    let mut rest = value;
    let mut probe = String::new();
    while let Ok(Some((prefix, _, suffix))) = parts(rest) {
        probe.push_str(prefix);
        probe.push_str("req-variable");
        rest = suffix;
    }
    if rest.contains("{{") {
        return false;
    }
    probe.push_str(rest);
    if value.starts_with("{{") && !probe.contains("://") {
        probe.insert_str(0, "https://");
    }
    reqwest::Url::parse(&probe).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https")
            && url.username().is_empty()
            && url.password().is_none()
    })
}

impl<Read: Fn(&str) -> Result<String, HttpError>> Resolver<Read> {
    pub fn new(bindings: HashMap<String, Binding>, read: Read, preview: bool) -> Self {
        Self {
            bindings,
            cached: HashMap::new(),
            read,
            preview,
            remaining: EXPANSION_LIMIT,
            cache_remaining: EXPANSION_LIMIT,
            references: 0,
        }
    }

    pub fn expand(&mut self, value: &str) -> Result<Expanded, HttpError> {
        let output = self.expand_nested(value, &mut Vec::new())?;
        self.remaining = self
            .remaining
            .checked_sub(output.text.len())
            .ok_or(HttpError::VariableLimit)?;
        Ok(output)
    }

    fn expand_nested(
        &mut self,
        mut value: &str,
        stack: &mut Vec<String>,
    ) -> Result<Expanded, HttpError> {
        let mut output = Expanded {
            text: String::new(),
            secret: false,
        };
        while let Some((prefix, name, suffix)) = parts(value)? {
            self.references += 1;
            if self.references > REFERENCE_LIMIT {
                return Err(HttpError::VariableLimit);
            }
            append(&mut output.text, prefix, self.remaining)?;
            let variable = self.resolve(name, stack)?;
            append(&mut output.text, &variable.text, self.remaining)?;
            output.secret |= variable.secret;
            value = suffix;
        }
        append(&mut output.text, value, self.remaining)?;
        Ok(output)
    }

    fn resolve(&mut self, name: &str, stack: &mut Vec<String>) -> Result<Expanded, HttpError> {
        if stack.iter().any(|entry| entry == name) {
            return Err(HttpError::CircularVariable);
        }
        if stack.len() >= DEPTH_LIMIT {
            return Err(HttpError::VariableLimit);
        }
        if let Some(value) = self.cached.get(name) {
            return Ok(value.clone());
        }
        let (value, secret) = match self.bindings.get(name).ok_or(HttpError::MissingVariable)? {
            Binding::Plain(value) => (value.clone(), false),
            Binding::Secret(_) if self.preview => (REDACTED.into(), true),
            Binding::Secret(id) => ((self.read)(id)?, true),
        };
        stack.push(name.to_owned());
        let mut expanded = self.expand_nested(&value, stack)?;
        stack.pop();
        expanded.secret |= secret;
        self.cache_remaining = self
            .cache_remaining
            .checked_sub(expanded.text.len())
            .ok_or(HttpError::VariableLimit)?;
        self.cached.insert(name.to_owned(), expanded.clone());
        Ok(expanded)
    }
}

fn append(output: &mut String, value: &str, limit: usize) -> Result<(), HttpError> {
    if output.len().saturating_add(value.len()) > limit {
        return Err(HttpError::VariableLimit);
    }
    output.push_str(value);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn no_secret(_: &str) -> Result<String, HttpError> {
        panic!("this test should never read a secret")
    }

    #[test]
    fn resolves_nested_values_but_redacts_secret_leaves_in_preview() {
        let bindings = || {
            HashMap::from([
                ("base".into(), Binding::Plain("https://{{host}}/api".into())),
                ("host".into(), Binding::Secret("opaque".into())),
            ])
        };
        let mut actual = Resolver::new(
            bindings(),
            |id: &str| {
                assert_eq!(id, "opaque");
                Ok("localhost".into())
            },
            false,
        );
        assert_eq!(
            actual.expand("{{base}}").unwrap().text,
            "https://localhost/api"
        );
        let output = Resolver::new(bindings(), no_secret, true)
            .expand("{{base}}")
            .unwrap();
        assert!(output.secret);
        assert_eq!(output.text, "https://[redacted]/api");
    }

    #[test]
    fn rejects_cycles_missing_names_and_expansion_bombs() {
        let bindings = HashMap::from([
            ("one".into(), Binding::Plain("{{two}}".into())),
            ("two".into(), Binding::Plain("{{one}}".into())),
            ("big".into(), Binding::Plain("A".repeat(65_536))),
        ]);
        let mut resolver = Resolver::new(bindings, no_secret, false);
        assert!(matches!(
            resolver.expand("{{one}}"),
            Err(HttpError::CircularVariable)
        ));
        assert!(matches!(
            resolver.expand("{{missing}}"),
            Err(HttpError::MissingVariable)
        ));
        assert!(matches!(
            resolver.expand(&"{{big}}".repeat(129)),
            Err(HttpError::VariableLimit)
        ));
        assert!(matches!(
            resolver.expand("{{bad name}}"),
            Err(HttpError::InvalidVariable)
        ));
    }
}
