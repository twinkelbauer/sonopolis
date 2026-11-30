import { useEffect, useState, type ReactNode } from 'react'

const REPO_URL = 'https://github.com/twinkelbauer/streetlight-symphony'

// Angaben gemäß § 5 DDG. Fill in real contact data before relying on this.
const OPERATOR = {
  name: 'Tassilo Winkelbauer',
  street: '[Straße Hausnummer]',
  city: '[PLZ Ort]',
  email: '[E-Mail-Adresse]',
}

type Page = 'impressum' | 'datenschutz' | null

/** Small always-visible corner with GitHub, Impressum and Datenschutz. */
export function Legal() {
  const [page, setPage] = useState<Page>(null)

  useEffect(() => {
    if (!page) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPage(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page])

  return (
    <>
      <nav className="legal-links">
        <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
        <button onClick={() => setPage('impressum')}>Impressum</button>
        <button onClick={() => setPage('datenschutz')}>Datenschutz</button>
      </nav>
      {page && (
        <div className="legal-modal" onClick={() => setPage(null)}>
          <article onClick={(e) => e.stopPropagation()}>
            <button className="legal-modal__close" onClick={() => setPage(null)} aria-label="Schließen">×</button>
            {page === 'impressum' ? <Impressum /> : <Datenschutz />}
          </article>
        </div>
      )}
    </>
  )
}

function Address() {
  return (
    <p>
      {OPERATOR.name}<br />
      {OPERATOR.street}<br />
      {OPERATOR.city}<br />
      Deutschland
    </p>
  )
}

function Impressum() {
  return (
    <>
      <h2>Impressum</h2>
      <h3>Angaben gemäß § 5 DDG</h3>
      <Address />
      <h3>Kontakt</h3>
      <p>E-Mail: {OPERATOR.email}</p>
      <h3>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h3>
      <Address />
      <h3>Projekt</h3>
      <p>
        Streetlight Symphony ist ein nicht-kommerzielles Hackathon-Projekt. Quellcode:{' '}
        <Ext href={REPO_URL}>{REPO_URL.replace('https://', '')}</Ext>
      </p>
      <h3>Haftung für Inhalte und Links</h3>
      <p>
        Die Inhalte dieser Seite wurden mit Sorgfalt erstellt. Für Richtigkeit, Vollständigkeit und Aktualität
        der dargestellten Daten wird keine Gewähr übernommen. Die Live-Daten stammen von Dritten und können
        verzögert, unvollständig oder fehlerhaft sein. Für Inhalte externer Links sind ausschließlich deren
        Betreiber verantwortlich.
      </p>
      <h3>Datenquellen und Lizenzen</h3>
      <ul>
        <li>
          Verkehrs- und Sensordaten: Freie und Hansestadt Hamburg, Urban Data Platform (
          <Ext href="https://iot.hamburg.de">iot.hamburg.de</Ext>), Datenlizenz Deutschland – Namensnennung 2.0
        </li>
        <li>
          Kartendaten © <Ext href="https://www.openstreetmap.org/copyright">OpenStreetMap-Mitwirkende</Ext>,
          Kartenstil © <Ext href="https://carto.com/attributions">CARTO</Ext>
        </li>
        <li>
          Drum-Samples: <Ext href="https://github.com/ritchse/tidal-drum-machines">tidal-drum-machines</Ext>
        </li>
      </ul>
    </>
  )
}

function Datenschutz() {
  return (
    <>
      <h2>Datenschutzerklärung</h2>
      <h3>1. Verantwortlicher</h3>
      <Address />
      <p>E-Mail: {OPERATOR.email}</p>
      <h3>2. Allgemeines</h3>
      <p>
        Diese Seite verwendet keine Cookies, kein Tracking und keine Analyse-Tools. Es gibt keine Registrierung
        und keine Formulare. Wir erheben selbst keine personenbezogenen Daten über das technisch Notwendige
        hinaus.
      </p>
      <h3>3. Hosting und Server-Logfiles</h3>
      <p>
        Beim Aufruf der Seite verarbeitet der Webserver technisch notwendige Daten (IP-Adresse, Datum und
        Uhrzeit, aufgerufene Datei, Browser-Typ, Referrer), um die Seite auszuliefern und den sicheren Betrieb
        zu gewährleisten. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem
        stabilen und sicheren Betrieb). Logdaten werden nach kurzer Zeit gelöscht.
      </p>
      <h3>4. Lokale Speicherung</h3>
      <p>
        Die Seite speichert die von dir eingestellte Höhe des Audio-Racks im Local Storage deines Browsers.
        Diese Information verlässt dein Gerät nicht und kann jederzeit über die Browser-Einstellungen gelöscht
        werden (§ 25 Abs. 2 Nr. 2 TDDDG).
      </p>
      <h3>5. Eingebundene Dienste Dritter</h3>
      <p>
        Für die Darstellung lädt dein Browser Inhalte direkt von folgenden Anbietern. Dabei wird technisch
        bedingt deine IP-Adresse an den jeweiligen Anbieter übertragen. Rechtsgrundlage ist Art. 6 Abs. 1
        lit. f DSGVO (berechtigtes Interesse an der Darstellung von Karte, Live-Daten und Klängen).
      </p>
      <ul>
        <li>
          <strong>CARTO</strong> (CartoDB Inc., USA): Kartenkacheln und Kartenstil.{' '}
          <Ext href="https://carto.com/privacy">Datenschutz</Ext>
        </li>
        <li>
          <strong>Urban Data Platform Hamburg</strong> (Landesbetrieb Geoinformation und Vermessung, Hamburg):
          Live-Sensordaten. <Ext href="https://www.hamburg.de/datenschutz">Datenschutz</Ext>
        </li>
        <li>
          <strong>GitHub</strong> (GitHub Inc., USA): Audio-Samples von raw.githubusercontent.com.{' '}
          <Ext href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement">
            Datenschutz
          </Ext>
        </li>
      </ul>
      <p>
        Bei Anbietern in den USA kann eine Übermittlung in ein Drittland stattfinden. GitHub ist unter dem
        EU-US Data Privacy Framework zertifiziert.
      </p>
      <h3>6. Deine Rechte</h3>
      <p>
        Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17),
        Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch (Art. 21).
        Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren, z. B. beim Hamburgischen
        Beauftragten für Datenschutz und Informationsfreiheit.
      </p>
      <p className="legal-modal__meta">Stand: November 2026</p>
    </>
  )
}

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}
