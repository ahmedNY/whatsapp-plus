import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildToastXml(senderName: string, transcript: string): string {
  const safeSender = escapeXml(senderName || 'WhatsApp');
  const trimmed = transcript.length > 260 ? `${transcript.slice(0, 257)}...` : transcript;
  const safeBody = escapeXml(trimmed);
  return (
    `<toast activationType="protocol" launch="whatsapp://">` +
    `<visual><binding template="ToastGeneric">` +
    `<text>${safeSender}</text>` +
    `<text>${safeBody}</text>` +
    `</binding></visual>` +
    `</toast>`
  );
}

const DEFAULT_POWERSHELL_AUMID =
  '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';

export function makeToastTag(messageId?: string): string {
  if (!messageId) return 'wa-plus';
  return crypto.createHash('sha1').update(messageId).digest('hex').slice(0, 16);
}

export async function showWindowsToast(
  senderName: string,
  transcript: string,
  tag?: string,
  aumid = DEFAULT_POWERSHELL_AUMID
): Promise<void> {
  const xml = buildToastXml(senderName, transcript);
  const encodedXml = Buffer.from(xml, 'utf8').toString('base64');
  const safeTag = makeToastTag(tag);

  const psScript = `
$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xmlText = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encodedXml}'))
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml($xmlText)
$toast = [Windows.UI.Notifications.ToastNotification]::new($doc)
$toast.Tag = '${safeTag}'
$toast.Group = 'WhatsAppPlus'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${aumid.replace(/'/g, "''")}').Show($toast)
`.trim();

  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
    { windowsHide: true, timeout: 8000 }
  );
}
