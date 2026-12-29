// The CSV file of the activity page. Pure, so the escaping can be tested.

export interface AuditExportRow {
  id: string
  createdAt: string
  action: string
  actorEmail: string | null
  targetLabel: string | null
  ipAddress: string | null
}

// A field starting with = + - @ (or tab/CR) is run as a formula by Excel and
// LibreOffice. Target labels are user-controlled (project names, emails), so
// such values get a leading apostrophe and export as text (OWASP CSV injection).
const FORMULA_START = /^[=+\-@\t\r]/

function csvField(value: string | null): string {
  if (value === null || value === '') return ''
  if (FORMULA_START.test(value)) value = `'${value}`
  // Quote when the value contains the separator, quotes or newlines; double
  // embedded quotes per RFC 4180.
  if (/[";\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`
  return value
}

/** Semicolon-separated (Excel-friendly in da-DK locales), RFC 4180 quoting. */
export function auditCsv(rows: AuditExportRow[]): string {
  const header = ['id', 'createdAt', 'action', 'actorEmail', 'targetLabel', 'ipAddress']
  const lines = [header.join(';')]
  for (const r of rows) {
    lines.push(
      [
        csvField(r.id),
        csvField(r.createdAt),
        csvField(r.action),
        csvField(r.actorEmail),
        csvField(r.targetLabel),
        csvField(r.ipAddress),
      ].join(';'),
    )
  }
  return lines.join('\r\n') + '\r\n'
}
