package auth

import (
	"context"

	"github.com/wneessen/go-mail"

	"swimapp/internal/config"
)

// Mailer envía un correo de texto.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}

// SMTPMailer envía por SMTP: Mailpit en local, el proveedor que toque en la nube.
type SMTPMailer struct{ Config config.SMTP }

func (m SMTPMailer) Send(ctx context.Context, to, subject, text string) error {
	msg := mail.NewMsg()
	if err := msg.From(m.Config.From); err != nil {
		return err
	}
	if err := msg.To(to); err != nil {
		return err
	}
	msg.Subject(subject)
	msg.SetBodyString(mail.TypeTextPlain, text)

	opts := []mail.Option{mail.WithPort(m.Config.Port), mail.WithTLSPolicy(mail.NoTLS)}
	if m.Config.TLS {
		opts[1] = mail.WithTLSPolicy(mail.TLSMandatory)
	}
	if m.Config.User != "" {
		opts = append(opts, mail.WithSMTPAuth(mail.SMTPAuthAutoDiscover),
			mail.WithUsername(m.Config.User), mail.WithPassword(m.Config.Password))
	}
	client, err := mail.NewClient(m.Config.Host, opts...)
	if err != nil {
		return err
	}
	return client.DialAndSendWithContext(ctx, msg)
}
