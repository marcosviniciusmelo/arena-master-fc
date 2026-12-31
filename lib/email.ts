// Keep configuration and delivery on the Node.js side of the application.
export function smtpReady() {
  const port = Number(process.env.SMTP_PORT)
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
    Number.isInteger(port) &&
    port > 0 &&
    port <= 65535 &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS &&
    process.env.SMTP_FROM?.trim(),
  )
}

export async function sendCode(email: string, code: string) {
  if (!smtpReady()) throw new Error('SMTP indisponível.')
  const { default: nodemailer } = await import('nodemailer')
  const host = process.env.SMTP_HOST!.trim()
  const port = Number(process.env.SMTP_PORT)
  const secure = port === 465
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    // Local mail sinks can run on loopback. Never downgrade a remote SMTP connection.
    requireTLS: !secure && host !== '127.0.0.1' && host !== '::1',
    auth: { user: process.env.SMTP_USER!.trim(), pass: process.env.SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
  })
  try {
    await transport.sendMail({
      from: process.env.SMTP_FROM!.trim(),
      to: { address: email, name: '' },
      subject: 'Seu código de acesso ao ARENA MASTER FC',
      textEncoding: 'quoted-printable',
      text: [
        'ARENA MASTER FC',
        'Use este código para entrar ou criar sua conta.',
        code,
        'Ele vale por 10 minutos e só pode ser usado uma vez.',
        'Não compartilhe o código. Se você não solicitou este acesso, ignore este e-mail.',
      ].join('\n\n'),
      html: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#061123;padding:28px 12px">
        <div style="max-width:430px;margin:0 auto;padding:32px 22px;background:#101f38;border-radius:18px;font:16px/1.55 Arial,sans-serif;color:#f8fbff">
          <div style="color:#ffffff;font-size:32px;font-weight:900;line-height:1;font-style:italic">ARENA</div>
          <div style="color:#baff39;font-size:11px;font-weight:900;letter-spacing:2px">MASTER FC</div>
          <h1 style="font-size:25px;line-height:1.2;margin-top:27px">Seu código de acesso</h1>
          <p>Use este código para entrar ou criar sua conta.</p>
          <div style="background:#07142c;border-radius:12px;text-align:center;padding:14px 0;font:bold 34px monospace;letter-spacing:5px;color:#baff39">
            ${code}
          </div>
          <p>Válido por <strong>10 minutos</strong> e para um único acesso.</p>
          <div style="color:#c6d5ee;font-size:14px">Não compartilhe o código. Se você não solicitou este acesso, ignore este e-mail.</div>
        </div></body></html>`,
    })
  } finally {
    transport.close()
  }
}
