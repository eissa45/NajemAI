{!! $heading !!}
@if ($status)
{!! $status !!}
@endif
@if ($lead)

{!! $lead !!}
@endif
@if ($file)

الملف المرفق: {!! $file['name'] !!}
@endif
@if ($bodyText !== '')

{!! $bodyText !!}
@endif
@if ($button)

{!! $button['label'] !!}: {!! $button['url'] !!}
@endif

—
@if ($note){!! $note !!}
@endif
رسالة آلية من نجم للذكاء الاصطناعي — najemai.ae
