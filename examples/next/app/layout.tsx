import './style.css'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const key = encodeURIComponent(process.env.NEXT_PUBLIC_GRUNDTONE_API_KEY ?? '')
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href={`https://studio.example/k/${key}/tokens.css`} />
      </head>
      <body>{children}</body>
    </html>
  )
}
