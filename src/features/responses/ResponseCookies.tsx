import { Cookie } from 'lucide-react'
import { EmptyState } from '../../components/ui/EmptyState'
import type { HttpResponse } from './http-response'

function flagValue(value: boolean | null) {
  return value === null ? '—' : value ? 'Yes' : 'No'
}

export function ResponseCookies({ cookies }: { cookies: HttpResponse['cookies'] }) {
  if (cookies.length === 0) {
    return (
      <EmptyState
        description="The response has no readable Set-Cookie headers."
        icon={Cookie}
        title="No response cookies"
      />
    )
  }

  return (
    <div className="response-data">
      <table aria-label="Response cookies" className="response-table cookie-table">
        <thead>
          <tr>
            {[
              'Name',
              'Value',
              'Domain',
              'Path',
              'Expires',
              'Max-Age',
              'Secure',
              'HttpOnly',
              'SameSite',
            ].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cookies.map((cookie, index) => (
            <tr key={index}>
              <th scope="row">{cookie.name}</th>
              <td>{cookie.value}</td>
              <td>{cookie.domain ?? '—'}</td>
              <td>{cookie.path ?? '—'}</td>
              <td>
                {cookie.expiresAt === null ? '—' : new Date(cookie.expiresAt * 1000).toUTCString()}
              </td>
              <td>{cookie.maxAgeSeconds === null ? '—' : `${cookie.maxAgeSeconds} s`}</td>
              <td>{flagValue(cookie.secure)}</td>
              <td>{flagValue(cookie.httpOnly)}</td>
              <td>{cookie.sameSite ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
