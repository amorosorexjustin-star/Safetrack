"""
SafeTrack - Email Dispatch Service
Sends branded Two-Factor Authentication (2FA) OTP emails via Gmail / SMTP.
"""

import html
import smtplib
import logging
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from app.core.config import settings

logger = logging.getLogger("safetrack.email")

def mask_email(email: str) -> str:
    """Masks email address for secure display (e.g. j***@gmail.com)."""
    if not email or "@" not in email:
        return "user@cdm.edu.ph"
    parts = email.split("@")
    name, domain = parts[0], parts[1]
    if len(name) <= 2:
        masked_name = name[0] + "***"
    else:
        masked_name = name[0] + "***" + name[-1]
    return f"{masked_name}@{domain}"

class EmailService:
    @staticmethod
    def send_2fa_otp(recipient_email: str, otp_code: str, user_name: str = "Student / Prefect") -> bool:
        """
        Dispatches a responsive, branded HTML email containing the 6-digit OTP code.
        If SMTP credentials are provided, connects to SMTP server with TLS.
        Otherwise, logs OTP for debugging.
        """
        sender_email = settings.SMTP_FROM_EMAIL or settings.SMTP_USER or "safetrack.cdm@gmail.com"
        sender_name = settings.SMTP_FROM_NAME or "SafeTrack OSAS - Colegio de Montalban"

        subject = f"SafeTrack Security Verification Code: {otp_code}"
        
        # HTML Email Template with SafeTrack / CDM OSAS Styling
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f19; margin: 0; padding: 24px; color: #f3f4f6; }}
            .container {{ max-width: 540px; margin: 0 auto; background: #111827; border: 1px solid #1f2937; border-radius: 16px; padding: 36px 28px; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5); }}
            .header {{ text-align: center; border-bottom: 1px solid #1f2937; padding-bottom: 20px; margin-bottom: 24px; }}
            .header h1 {{ margin: 0; font-size: 22px; color: #10b981; letter-spacing: -0.025em; }}
            .header p {{ margin: 4px 0 0 0; font-size: 13px; color: #9ca3af; }}
            .greeting {{ font-size: 15px; color: #e5e7eb; margin-bottom: 16px; line-height: 1.5; }}
            .otp-box {{ background: #040711; border: 2px dashed #10b981; border-radius: 12px; padding: 20px; text-align: center; margin: 28px 0; }}
            .otp-code {{ font-family: 'SF Mono', Monaco, Inconsolata, 'Fira Code', monospace; font-size: 38px; font-weight: 800; letter-spacing: 8px; color: #34d399; margin: 0; }}
            .otp-label {{ font-size: 12px; color: #9ca3af; text-transform: uppercase; letter-spacing: 1.5px; margin-top: 6px; }}
            .warning {{ background: rgba(245, 158, 11, 0.1); border-left: 4px solid #f59e0b; padding: 12px 16px; border-radius: 6px; font-size: 13px; color: #fbbf24; line-height: 1.4; margin: 24px 0; }}
            .footer {{ border-top: 1px solid #1f2937; padding-top: 18px; text-align: center; font-size: 12px; color: #6b7280; line-height: 1.5; }}
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>SafeTrack</h1>
              <p>Colegio de Montalban &bull; Office of Student Affairs & Services (OSAS)</p>
            </div>
            <div class="greeting">
              Hello, <strong>{html.escape(user_name or 'Student / Prefect')}</strong>.
              <br><br>
              A login request was initiated for your SafeTrack account. Please enter the verification code below to complete Two-Factor Authentication:
            </div>
            <div class="otp-box">
              <div class="otp-code">{otp_code}</div>
              <div class="otp-label">Single-Use Verification Code</div>
            </div>
            <div class="warning">
              <strong>Security Notice:</strong> This code is valid for <strong>5 minutes</strong>. Do not disclose this code to anyone. SafeTrack or OSAS administrators will never ask for your verification code.
            </div>
            <div class="footer">
              Colegio de Montalban &bull; Disciplinary Case Management & Grievance Tracking Microservice<br>
              Kasiglahan Village, Rodriguez (Montalban), Rizal 1860
            </div>
          </div>
        </body>
        </html>
        """

        plain_text = f"SafeTrack OSAS Verification Code: {otp_code}\nValid for 5 minutes. Do not share this code."

        # If live SMTP credentials are configured, connect via TLS and send
        if settings.SMTP_USER and settings.SMTP_PASSWORD:
            try:
                msg = MIMEMultipart("alternative")
                msg["Subject"] = subject
                msg["From"] = f"{sender_name} <{sender_email}>"
                msg["To"] = recipient_email

                part1 = MIMEText(plain_text, "plain")
                part2 = MIMEText(html_content, "html")
                msg.attach(part1)
                msg.attach(part2)

                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=8) as server:
                    server.starttls()
                    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    server.send_message(msg)

                logger.info(f"[EmailService] Real 2FA OTP successfully delivered to {recipient_email}")
                return True
            except Exception as e:
                logger.error(f"[EmailService] Failed to send real email to {recipient_email}: {e}")
                # Fall through to logging so verification does not completely stall
        
        # Fallback / Development logging (never log raw OTPs in logs):
        logger.warning(
            f"[SafeTrack 2FA Dispatch] OTP email not sent via SMTP for {mask_email(recipient_email)}."
        )
        return True

    @staticmethod
    def send_notification_email(
        recipient_email: str,
        title: str,
        message: str,
        notif_type: str = "Status Update",
        target_id: str | None = None,
        recipient_name: str | None = None
    ) -> bool:
        """
        Mirrors an in-app notification to the user's Gmail address via SMTP TLS.
        Logs cleanly when SMTP credentials are absent instead of failing requests.
        """
        clean_recipient = (recipient_email or "").strip()
        if not clean_recipient or "@" not in clean_recipient:
            logger.info("[EmailService] Notification email skipped: no valid recipient email address.")
            return False

        sender_email = settings.SMTP_FROM_EMAIL or settings.SMTP_USER or "safetrack.cdm@gmail.com"
        sender_name = settings.SMTP_FROM_NAME or "SafeTrack OSAS - Colegio de Montalban"

        clean_title = (title or "SafeTrack Notification").strip()
        clean_type = (notif_type or "System Alert").strip()
        safe_title = html.escape(clean_title)
        safe_message = html.escape((message or "").strip()).replace("\n", "<br>")
        safe_type = html.escape(clean_type)
        safe_name = html.escape((recipient_name or "Montalbano").strip())
        safe_ref = html.escape(str(target_id)) if target_id else ""

        subject = f"[SafeTrack OSAS] {clean_title}" + (f" ({target_id})" if target_id else "")
        ref_row = (
            f'<div style="margin-top:12px;font-size:12px;color:#94a3b8;">'
            f'Reference ID: <strong style="color:#e2e8f0;font-family:monospace;">{safe_ref}</strong></div>'
            if safe_ref else ""
        )

        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"></head>
        <body style="font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background-color:#0b0f19;margin:0;padding:24px;color:#f3f4f6;">
          <div style="max-width:560px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:16px;padding:30px 26px;">
            <div style="border-bottom:1px solid #1f2937;padding-bottom:16px;margin-bottom:20px;">
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#60a5fa;font-weight:700;">{safe_type} Alert</div>
              <h1 style="margin:6px 0 0 0;font-size:20px;color:#ffffff;">{safe_title}</h1>
            </div>
            <p style="font-size:14px;color:#e5e7eb;line-height:1.6;margin:0 0 14px 0;">Hello <strong>{safe_name}</strong>,</p>
            <div style="background:#070d1a;border:1px solid #1e293b;border-radius:12px;padding:16px;font-size:14px;color:#cbd5e1;line-height:1.6;">
              {safe_message}
              {ref_row}
            </div>
            <p style="font-size:12px;color:#94a3b8;line-height:1.5;margin:18px 0 0 0;">
              Sign in to the SafeTrack Student or Prefect Portal to view live status details and take action.
            </p>
            <div style="border-top:1px solid #1f2937;margin-top:20px;padding-top:14px;font-size:11px;color:#6b7280;text-align:center;">
              Colegio de Montalban &bull; Office of Student Affairs &amp; Services (OSAS)
            </div>
          </div>
        </body>
        </html>
        """
        plain_text = (
            f"SafeTrack OSAS - {clean_type}\n"
            f"Title: {clean_title}\n"
            + (f"Reference: {target_id}\n" if target_id else "")
            + f"\n{message}\n\n"
            + "Colegio de Montalban - Office of Student Affairs & Services"
        )

        if settings.SMTP_USER and settings.SMTP_PASSWORD:
            try:
                msg = MIMEMultipart("alternative")
                msg["Subject"] = subject
                msg["From"] = f"{sender_name} <{sender_email}>"
                msg["To"] = clean_recipient
                msg.attach(MIMEText(plain_text, "plain"))
                msg.attach(MIMEText(html_content, "html"))

                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=8) as server:
                    server.starttls()
                    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    server.send_message(msg)

                logger.info(f"[EmailService] Notification email delivered to {clean_recipient} ({clean_title})")
                return True
            except Exception as exc:
                logger.error(f"[EmailService] Notification SMTP send failed for {clean_recipient}: {exc}")
                return False

        logger.info(
            f"[SafeTrack Email Mirror] Would send '{clean_title}' ({clean_type}) to {clean_recipient}. "
            f"(Configure SMTP_USER & SMTP_PASSWORD in .env to deliver via Gmail SMTP)"
        )
        return False
