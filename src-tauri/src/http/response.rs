use std::{fmt::Write, io, pin::Pin, time::Instant};

use async_compression::tokio::bufread::{BrotliDecoder, GzipDecoder, ZlibDecoder, ZstdDecoder};
use encoding_rs::{DecoderResult, Encoding, UTF_8};
use futures_util::TryStreamExt;
use reqwest::{
    Response, StatusCode, Version,
    header::{CONTENT_ENCODING, CONTENT_TYPE, HeaderMap, SET_COOKIE},
};
use tokio::io::{AsyncBufRead, AsyncReadExt, BufReader};
use tokio_util::io::StreamReader;

use super::{HttpError, HttpResponse, RedirectHop, ResponseBody, ResponseCookie, ResponseHeader};

type Reader = Pin<Box<dyn AsyncBufRead + Send>>;

fn format_header(value: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(value) {
        return text.to_owned();
    }
    let mut output = String::new();
    for &byte in value {
        if byte.is_ascii_graphic() && byte != b'\\' || matches!(byte, b' ' | b'\t') {
            output.push(char::from(byte));
        } else {
            let _ = write!(output, "\\x{byte:02x}");
        }
    }
    output
}

fn response_cookies(headers: &HeaderMap) -> Vec<ResponseCookie> {
    headers
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|header| {
            let parsed =
                cookie::Cookie::parse(std::str::from_utf8(header.as_bytes()).ok()?).ok()?;
            Some(ResponseCookie {
                name: parsed.name().to_owned(),
                value: parsed.value().to_owned(),
                domain: parsed.domain().map(str::to_owned),
                path: parsed.path().map(str::to_owned),
                expires_at: parsed.expires_datetime().map(|date| date.unix_timestamp()),
                max_age_seconds: parsed.max_age().map(|age| age.whole_seconds()),
                secure: parsed.secure(),
                http_only: parsed.http_only(),
                same_site: parsed.same_site().map(|site| site.to_string()),
            })
        })
        .collect()
}

fn encodings(headers: &HeaderMap) -> Result<Vec<String>, HttpError> {
    let mut encodings = Vec::new();
    for value in headers.get_all(CONTENT_ENCODING) {
        let value = value.to_str().map_err(|_| HttpError::Decode)?;
        for encoding in value.split(',').map(str::trim) {
            if !encoding.is_empty() && !encoding.eq_ignore_ascii_case("identity") {
                if encodings.len() == 4 {
                    return Err(HttpError::Decode);
                }
                encodings.push(encoding.to_ascii_lowercase());
            }
        }
    }
    Ok(encodings)
}

async fn read_body(
    response: Response,
    encodings: &[String],
    limit: usize,
) -> Result<(Vec<u8>, bool), HttpError> {
    let stream = response.bytes_stream().map_err(io::Error::other);
    let mut reader: Reader = Box::pin(StreamReader::new(stream));
    for encoding in encodings.iter().rev().map(String::as_str) {
        reader = match encoding {
            "gzip" | "x-gzip" => {
                let mut decoder = GzipDecoder::new(reader);
                decoder.multiple_members(true);
                Box::pin(BufReader::new(decoder))
            }
            "br" => Box::pin(BufReader::new(BrotliDecoder::new(reader))),
            "deflate" => Box::pin(BufReader::new(ZlibDecoder::new(reader))),
            "zstd" => {
                let mut decoder = ZstdDecoder::new_for_http(reader);
                decoder.multiple_members(true);
                Box::pin(BufReader::new(decoder))
            }
            _ => return Err(HttpError::Decode),
        };
    }

    let mut bytes = Vec::new();
    let mut buffer = [0_u8; 16 * 1024];
    loop {
        let remaining = limit - bytes.len();
        let read_limit = buffer.len().min(remaining + 1);
        let count = reader
            .read(&mut buffer[..read_limit])
            .await
            .map_err(|error| {
                if let Some(transport) = error
                    .get_ref()
                    .and_then(|error| error.downcast_ref::<reqwest::Error>())
                {
                    super::classify_transport(transport)
                } else {
                    HttpError::Decode
                }
            })?;
        if count == 0 {
            return Ok((bytes, false));
        }
        bytes.extend_from_slice(&buffer[..count.min(remaining)]);
        if count > remaining {
            return Ok((bytes, true));
        }
    }
}

fn decode_text(mut bytes: Vec<u8>, charset: &'static Encoding, truncated: bool) -> Option<String> {
    if charset == UTF_8 {
        return match String::from_utf8(bytes) {
            Ok(text) => Some(text),
            Err(error) if truncated && error.utf8_error().error_len().is_none() => {
                let end = error.utf8_error().valid_up_to();
                bytes = error.into_bytes();
                bytes.truncate(end);
                String::from_utf8(bytes).ok()
            }
            Err(_) => None,
        };
    }
    let mut decoder = charset.new_decoder_without_bom_handling();
    let mut output =
        String::with_capacity(decoder.max_utf8_buffer_length_without_replacement(bytes.len())?);
    let (result, _) = decoder.decode_to_string_without_replacement(&bytes, &mut output, !truncated);
    (result == DecoderResult::InputEmpty).then_some(output)
}

fn interpret(mut bytes: Vec<u8>, content_type: Option<&str>, truncated: bool) -> ResponseBody {
    if bytes.is_empty() {
        return ResponseBody::Empty;
    }
    let mime = content_type.and_then(|content_type| content_type.parse::<mime::Mime>().ok());
    let textual = match &mime {
        Some(mime) => {
            mime.type_() == mime::TEXT
                || matches!(
                    mime.subtype().as_str(),
                    "json" | "xml" | "javascript" | "x-www-form-urlencoded"
                )
                || mime
                    .suffix()
                    .is_some_and(|suffix| matches!(suffix.as_str(), "json" | "xml"))
        }
        None => {
            Encoding::for_bom(&bytes).is_some()
                || std::str::from_utf8(&bytes).is_ok_and(|text| {
                    !text.chars().any(|character| {
                        character.is_control() && !matches!(character, '\n' | '\r' | '\t')
                    })
                })
        }
    };
    if !textual {
        return ResponseBody::Binary;
    }
    let label = mime.as_ref().and_then(|mime| mime.get_param(mime::CHARSET));
    let encoding = if let Some((encoding, length)) = Encoding::for_bom(&bytes) {
        bytes.drain(..length);
        encoding
    } else if let Some(label) = label {
        let Some(encoding) = Encoding::for_label(label.as_str().as_bytes()) else {
            return ResponseBody::InvalidText {
                charset: label.to_string(),
            };
        };
        encoding
    } else {
        UTF_8
    };
    match decode_text(bytes, encoding, truncated) {
        Some(text) => ResponseBody::Text { text },
        None => ResponseBody::InvalidText {
            charset: encoding.name().to_owned(),
        },
    }
}

pub(super) async fn collect(
    response: Response,
    redirects: Vec<RedirectHop>,
    start: Instant,
    head: bool,
    limit: usize,
) -> Result<HttpResponse, HttpError> {
    let status = response.status();
    let status_text = response
        .extensions()
        .get::<hyper::ext::ReasonPhrase>()
        .map(|reason| format_header(reason.as_bytes()))
        .or_else(|| status.canonical_reason().map(str::to_owned));
    let version = match response.version() {
        Version::HTTP_09 => "HTTP/0.9",
        Version::HTTP_10 => "HTTP/1.0",
        Version::HTTP_11 => "HTTP/1.1",
        Version::HTTP_2 => "HTTP/2",
        Version::HTTP_3 => "HTTP/3",
        _ => "Unknown",
    };
    let final_url = response.url().to_string();
    let headers = response.headers();
    let content_type = headers
        .get(CONTENT_TYPE)
        .map(|value| format_header(value.as_bytes()));
    let cookies = response_cookies(headers);
    let skip_body = head
        || status.is_informational()
        || matches!(
            status,
            StatusCode::NO_CONTENT | StatusCode::RESET_CONTENT | StatusCode::NOT_MODIFIED
        )
        || response.content_length() == Some(0);
    let encodings = if skip_body {
        Vec::new()
    } else {
        encodings(headers)?
    };
    let headers = headers
        .iter()
        .map(|(name, value)| ResponseHeader {
            name: name.as_str().to_owned(),
            value: format_header(value.as_bytes()),
        })
        .collect();
    let (bytes, truncated) = if skip_body {
        (Vec::new(), false)
    } else {
        read_body(response, &encodings, limit).await?
    };
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    let decoded_bytes = bytes.len();
    Ok(HttpResponse {
        status: status.as_u16(),
        status_text,
        version,
        final_url,
        headers,
        body: interpret(bytes, content_type.as_deref(), truncated),
        content_type,
        decoded_bytes,
        elapsed_ms,
        redirects,
        cookies,
        truncated,
    })
}
