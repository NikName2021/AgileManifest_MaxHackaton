import { useRef, useState } from 'react'
import { Button } from '@maxhub/max-ui'
import { Copy, ExternalLink, Mail, MessageCircle, Phone } from 'lucide-react'
import type { Application } from '../../entities/hiring'
import { useSession } from '../session/context'
import { candidateContact } from './model'
import { contactLink } from './contactActions'

export function Contact({
  value,
  profile = false,
  fromPortal = false,
}: {
  value: string
  profile?: boolean
  fromPortal?: boolean
}) {
  const { bridge } = useSession()
  const [message, setMessage] = useState('')
  const [copying, setCopying] = useState(false)
  const copyLock = useRef(false)
  const parsed = contactLink(value, fromPortal)
  const link = profile && parsed?.kind !== 'phone' ? undefined : parsed
  const Icon =
    link?.kind === 'phone'
      ? Phone
      : link?.kind === 'email'
        ? Mail
        : link?.kind === 'portal'
          ? ExternalLink
          : MessageCircle
  const external = link?.kind === 'max' || link?.kind === 'portal'
  async function copy() {
    if (copyLock.current) return
    copyLock.current = true
    setCopying(true)
    setMessage('')
    try {
      await navigator.clipboard.writeText(value)
      setMessage(profile ? 'Телефон профиля скопирован.' : 'Контакт скопирован.')
    } catch {
      setMessage('Не удалось скопировать. Выделите и скопируйте контакт вручную.')
    } finally {
      copyLock.current = false
      setCopying(false)
    }
  }
  return (
    <div className="candidate-contact-item">
      {profile && <p className="secondary-contact">Телефон профиля</p>}
      <div className="candidate-contact-row">
        <p className="candidate-contact-value">{value}</p>
        <div className="candidate-contact-actions">
          <Button
            variant="ghost"
            size="small"
            className="contact-copy-icon"
            disabled={copying}
            aria-label={profile ? 'Копировать телефон профиля' : 'Копировать контакт'}
            onClick={() => void copy()}
          >
            <Copy size={18} aria-hidden="true" />
          </Button>
          {link && (
            <a
              className={`candidate-contact-link${link.kind === 'phone' ? ' contact-phone' : ''}`}
              href={link.href}
              target={external ? '_blank' : undefined}
              rel={external ? 'noopener noreferrer' : undefined}
              aria-label={profile ? 'Позвонить по телефону профиля' : link.label}
              onClick={(event) => {
                if (
                  link.kind !== 'max' ||
                  !bridge?.openMaxLink ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return
                try {
                  bridge.openMaxLink(link.href)
                  event.preventDefault()
                } catch {
                  // A normal link remains available when the native client rejects the call.
                }
              }}
            >
              <Icon size={16} aria-hidden="true" />
              <span className="contact-action-label">{link.label}</span>
            </a>
          )}
        </div>
      </div>
      <p className="copy-result" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  )
}

export function CandidateContacts({
  application,
  compact = false,
}: {
  application: Application
  compact?: boolean
}) {
  const { bridge } = useSession()
  const [copied, setCopied] = useState(false)
  const [failure, setFailure] = useState('')
  const contact = candidateContact(application)
  const phone = application.candidate.phone?.trim() || ''
  const phoneLink = contactLink(phone)
  const duplicate =
    contact === phone ||
    (phoneLink?.kind === 'phone' && phoneLink.href === contactLink(contact)?.href)
  if (compact) {
    const link = contactLink(contact)
    return (
      <div className="application-contact-buttons">
        <Button
          variant="secondary"
          disabled={!contact}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(contact)
              setCopied(true)
              setFailure('')
            } catch {
              setFailure('Не удалось скопировать контакт')
            }
          }}
        >
          <Copy size={18} />
          {copied ? 'Скопировано' : 'Контакт'}
        </Button>
        {link && (
          <Button asChild className="primary-button">
            <a
              href={link.href}
              target={link.kind === 'max' ? '_blank' : undefined}
              rel="noopener noreferrer"
              onClick={(event) => {
                if (
                  link.kind !== 'max' ||
                  !bridge?.openMaxLink ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return
                try {
                  bridge.openMaxLink(link.href)
                  event.preventDefault()
                } catch {
                  /* Keep the normal link available. */
                }
              }}
            >
              <MessageCircle size={18} />
              {link.kind === 'max' ? 'Написать в MAX' : link.label}
            </a>
          </Button>
        )}
        {phone && !duplicate && <Contact key={`profile:${phone}`} value={phone} profile />}
        {failure && (
          <div role="alert">
            <p>{failure}. Выделите и скопируйте контакт вручную.</p>
            <p className="candidate-contact-value">{contact}</p>
          </div>
        )}
        {!contact && <p>Кандидат не оставил контакт для связи.</p>}
      </div>
    )
  }
  return (
    <section className="application-contact">
      <h3>Контакт кандидата</h3>
      {contact ? (
        <Contact key={contact} value={contact} fromPortal={application.source === 'trudvsem'} />
      ) : (
        <p>Кандидат не оставил контакт для связи.</p>
      )}
      {phone && !duplicate && <Contact key={`profile:${phone}`} value={phone} profile />}
    </section>
  )
}
