<!DOCTYPE html>
<html lang="ar" dir="rtl" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{{ $mailSubject }}</title>
<style>
  @media (max-width: 620px) { .card { border-radius: 0 !important; } .pad { padding-left: 20px !important; padding-right: 20px !important; } }
  a { color: #6A2EBB; }
</style>
</head>
@php
  $tones = [
      'done' => ['#EFE7FB', '#5B3FB0'],
      'waiting' => ['#FBF3E3', '#806026'],
      'failed' => ['#FBE9EE', '#A3324E'],
  ];
  [$chipBg, $chipInk] = $tones[$statusTone] ?? $tones['done'];
  $font = "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif";
@endphp
<body style="margin:0;padding:0;background:#F6F3F9;-webkit-text-size-adjust:100%">
  {{-- Preview line in the inbox list. --}}
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F6F3F9">{{ $lead ?: $heading }}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F3F9">
    <tr>
      <td align="center" style="padding:28px 12px">
        <table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" dir="rtl"
          style="width:100%;max-width:600px;background:#FFFFFF;border-radius:18px;border:1px solid #E7E1EF;font-family:{{ $font }};direction:rtl;text-align:right">
          {{-- Header: the logo, then a gold rule. --}}
          <tr>
            <td class="pad" style="padding:26px 32px 18px">
              <img src="{{ $message->embed($logo) }}" width="208" alt="NAJEM AI 2.0 — نجم للذكاء الاصطناعي" style="display:block;width:208px;max-width:60%;height:auto;border:0">
            </td>
          </tr>
          <tr><td style="padding:0 32px"><div style="height:3px;line-height:3px;background:#C8A56A;border-radius:3px">&nbsp;</div></td></tr>

          {{-- Title, status and the one-line lead. --}}
          <tr>
            <td class="pad" style="padding:24px 32px 6px">
              @if ($status)
                <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:{{ $chipBg }};color:{{ $chipInk }};font-size:13px;font-weight:600;line-height:1.6">{{ $status }}</span>
              @endif
              <h1 style="margin:12px 0 6px;font-size:23px;line-height:1.45;color:#1C1424;font-weight:700">{{ $heading }}</h1>
              @if ($lead)
                <p style="margin:0;font-size:15px;line-height:1.8;color:#544C5E">{{ $lead }}</p>
              @endif
            </td>
          </tr>

          {{-- The attached file, named in its own band so it is not missed. --}}
          @if ($file)
            <tr>
              <td class="pad" style="padding:18px 32px 0">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F3F9;border-radius:14px;border:1px solid #E7E1EF">
                  <tr>
                    <td style="padding:14px 16px;font-size:14px;line-height:1.7;color:#1C1424">
                      <strong style="color:#806026">الملف المرفق</strong><br>
                      <bdi style="unicode-bidi:plaintext">{{ $file['name'] }}</bdi>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          @endif

          {{-- The result itself. --}}
          @if ($bodyHtml !== '')
            <tr>
              <td class="pad" style="padding:22px 32px 4px">{!! $bodyHtml !!}</td>
            </tr>
          @endif

          @if ($button)
            <tr>
              <td class="pad" style="padding:14px 32px 8px">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="border-radius:12px;background:#6A2EBB">
                      <a href="{{ $button['url'] }}" style="display:inline-block;padding:13px 26px;font-family:{{ $font }};font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:12px">{{ $button['label'] }}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          @endif

          {{-- Footer. --}}
          <tr>
            <td class="pad" style="padding:22px 32px 26px">
              <div style="height:1px;line-height:1px;background:#E7E1EF">&nbsp;</div>
              <p style="margin:16px 0 0;font-size:12.5px;line-height:1.8;color:#544C5E">
                @if ($note){{ $note }}<br>@endif
                رسالة آلية من نجم للذكاء الاصطناعي، فلا تردّ عليها. لإدارة الإشعارات افتح الإعدادات في حسابك.<br>
                <a href="{{ $site }}" style="color:#6A2EBB;text-decoration:none">najemai.ae</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
