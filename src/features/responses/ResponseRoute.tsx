import { ChevronDown } from 'lucide-react'
import type { HttpResponse } from './http-response'

export function ResponseRoute({ response }: { response: HttpResponse }) {
  return (
    <details className="response-route">
      <summary>
        {response.version}
        <ChevronDown aria-hidden="true" size={13} />
      </summary>
      <div className="response-route-content">
        <dl>
          <dt>Final URL</dt>
          <dd>{response.finalUrl}</dd>
          {response.contentType && (
            <>
              <dt>Content type</dt>
              <dd>{response.contentType}</dd>
            </>
          )}
        </dl>
        {response.redirects.length > 0 && (
          <>
            <p>Redirects</p>
            <ol>
              {response.redirects.map((redirect, index) => (
                <li key={index}>
                  <span>
                    {redirect.status} {redirect.fromUrl}
                  </span>
                  <span>→ {redirect.toUrl}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </details>
  )
}
