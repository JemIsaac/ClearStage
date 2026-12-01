// The "Share with…" invite email. Built with tables and inline styles so it looks right in Outlook,
// which draws email with Word (the button has a VML version for that).
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const DOWNLOAD = 'https://github.com/JemIsaac/ClearStage/releases/latest';

function inviteEmail({ name, color, from, url, role }) {
  const access = role === 'view' ? 'View only: you’ll get every change, but yours stay on your PC' : 'You can edit: changes you make are shared too';
  const ws = esc(name || 'Workspace'), by = esc(from || 'another PC'), link = esc(url);
  const tint = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#4c7dff';
  const initial = esc((String(name || '?').trim()[0] || '?').toUpperCase());
  const btn = '#2f5fe0';
  const font = "font-family:'Segoe UI',Arial,sans-serif;";
  const step = (n, title, text) => `
              <tr>
                <td width="28" valign="top" style="padding:0 0 14px 0;">
                  <div style="width:22px;height:22px;line-height:22px;border-radius:11px;background:#eef2fd;color:${btn};text-align:center;${font}font-size:12px;font-weight:600;">${n}</div>
                </td>
                <td valign="top" style="padding:1px 0 14px 8px;${font}font-size:14px;line-height:20px;color:#3d4452;"><strong style="color:#171b23;font-weight:600;">${title}</strong><br>${text}</td>
              </tr>`;
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${ws} was shared with you</title></head>
<body style="margin:0;padding:0;background:#f4f5f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f5f8;">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #e3e6ec;border-radius:12px;">
      <tr><td style="height:6px;line-height:6px;font-size:0;background:${tint};border-radius:12px 12px 0 0;">&nbsp;</td></tr>
      <tr><td style="padding:28px 32px 8px 32px;${font}font-size:13px;color:#6b7280;letter-spacing:0;">ClearStage</td></tr>
      <tr><td style="padding:0 32px;">
        <h1 style="margin:0 0 8px 0;${font}font-size:24px;line-height:30px;font-weight:600;color:#171b23;">You’re invited to a shared workspace</h1>
        <p style="margin:0 0 24px 0;${font}font-size:15px;line-height:22px;color:#3d4452;">${by} shared a ClearStage workspace with you. Once you join, its playlists, library and media stay the same on both PCs.</p>
      </td></tr>
      <tr><td style="padding:0 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f7f8fa;border:1px solid #e9ecf1;border-radius:10px;">
          <tr>
            <td width="72" style="padding:16px 0 16px 16px;">
              <div style="width:56px;height:56px;line-height:56px;border-radius:10px;background:${tint};color:#ffffff;text-align:center;${font}font-size:26px;font-weight:600;">${initial}</div>
            </td>
            <td style="padding:16px 16px 16px 12px;${font}">
              <div style="font-size:12px;line-height:16px;color:#6b7280;">Workspace</div>
              <div style="font-size:18px;line-height:24px;font-weight:600;color:#171b23;">${ws}</div>
              <div style="font-size:13px;line-height:18px;color:#6b7280;">Shared from ${by}</div>
              <div style="font-size:13px;line-height:18px;color:#3d4452;padding-top:4px;">${access}</div>
            </td>
          </tr>
        </table>
      </td></tr>
      <tr><td align="center" style="padding:28px 32px;">
        <!--[if mso]>
        <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${link}" style="height:46px;v-text-anchor:middle;width:240px;" arcsize="18%" stroke="f" fillcolor="${btn}">
          <w:anchorlock/><center style="color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:16px;font-weight:600;">Join workspace</center>
        </v:roundrect>
        <![endif]-->
        <!--[if !mso]><!-->
        <a href="${link}" style="display:inline-block;background:${btn};color:#ffffff;${font}font-size:16px;font-weight:600;line-height:46px;padding:0 36px;border-radius:8px;text-decoration:none;">Join workspace</a>
        <!--<![endif]-->
      </td></tr>
      <tr><td style="padding:0 32px;">
        <h2 style="margin:0 0 14px 0;${font}font-size:16px;line-height:22px;font-weight:600;color:#171b23;">What happens next</h2>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${step(1, 'Add the folder', `You’ll also get an email from OneDrive about “${ws}”. Open it and choose <strong>Add shortcut to My files</strong>.`)}${step(2, 'Click Join workspace', 'ClearStage opens on your PC. If your browser asks, choose Open.')}${step(3, 'Choose Add workspace', `“${ws}” appears on your home screen and fills in as it syncs.`)}
        </table>
      </td></tr>
      <tr><td style="padding:8px 32px 28px 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e9ecf1;">
          <tr><td style="padding-top:16px;${font}font-size:13px;line-height:20px;color:#6b7280;">
            <strong style="color:#3d4452;font-weight:600;">Don’t have ClearStage yet?</strong> <a href="${DOWNLOAD}" style="color:${btn};">Download it</a>, install it, then click Join workspace again.<br>
            Button not working? Copy this link into your browser:<br><a href="${link}" style="color:#6b7280;word-break:break-all;">${link}</a>
          </td></tr>
        </table>
      </td></tr>
    </table>
    <p style="margin:16px 0 0 0;${font}font-size:12px;color:#9aa1ad;">Sent from ClearStage, a free presentation app</p>
  </td></tr>
</table>
</body></html>`;
  const text = `You're invited to a shared ClearStage workspace\n\n${name} (shared from ${from || 'another PC'})\n${access}\n\nJoin workspace: ${url}\n\nWhat happens next\n1. Open the OneDrive email about ${name} and choose Add shortcut to My files.\n2. Click the link. ClearStage opens on your PC.\n3. Choose Add workspace.\n\nDon't have ClearStage yet? Download it: ${DOWNLOAD}\n`;
  return { html, text };
}

module.exports = { inviteEmail };
