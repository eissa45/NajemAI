'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, FolderOpen, Loader2, Plus, Save, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { scannedNote, scannedPdfText } from '@/lib/memoryPdf';
import { useLocale } from '@/lib/useT';
import {
  EMIRATES_AR,
  EMIRATES_EN,
  LINK_KINDS,
  LINK_KIND_AR,
  LINK_KIND_EN,
  LINK_PLACEHOLDER,
  LINK_PLACEHOLDER_EN,
  MEMORY_EXTENSIONS,
  MEMORY_MAX_BYTES,
  type LinkKind,
  type MemoryFileRow,
  type OrganizationSettings,
  type SettingsLink,
} from '@/types/settings';

const FIELDS = ['organization_name', 'contact_name', 'phone', 'whatsapp', 'email', 'emirate', 'trade_license', 'trn'] as const;
type Field = (typeof FIELDS)[number];
type Form = Record<Field, string>;

const size = (bytes: number, en: boolean) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} ${en ? 'MB' : 'م.ب'}`
    : `${Math.max(1, Math.round(bytes / 1024))} ${en ? 'KB' : 'ك.ب'}`;
const DATES = {
  ar: new Intl.DateTimeFormat('ar-AE-u-nu-latn', { dateStyle: 'medium' }),
  en: new Intl.DateTimeFormat('en-AE', { dateStyle: 'medium' }),
};

export function SettingsForm() {
  const router = useRouter();
  const locale = useLocale();
  const en = locale === 'en';
  const t = useCallback((ar: string, english: string) => (en ? english : ar), [en]);
  const DATE = en ? DATES.en : DATES.ar;
  const EMIRATES = en ? EMIRATES_EN : EMIRATES_AR;
  const LINK_KIND = en ? LINK_KIND_EN : LINK_KIND_AR;
  const PLACEHOLDER = en ? LINK_PLACEHOLDER_EN : LINK_PLACEHOLDER;
  const [form, setForm] = useState<Form | null>(null);
  const [links, setLinks] = useState<SettingsLink[]>([]);
  const [files, setFiles] = useState<MemoryFileRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loadError, setLoadError] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  const apply = (data: OrganizationSettings) => {
    setForm(Object.fromEntries(FIELDS.map(f => [f, data[f] ?? ''])) as Form);
    setLinks(data.links);
    setFiles(data.files);
  };

  const load = useCallback(async () => {
    const response = await fetch('/api/settings', { cache: 'no-store' });
    if (response.status === 401) return router.refresh();
    const body = await response.json().catch(() => null);
    if (!response.ok) return setLoadError(body?.error ?? t('تعذر تحميل الإعدادات.', 'Settings couldn’t be loaded.'));
    setLoadError('');
    apply(body);
  }, [router, t]);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    if (!form) return;
    setSaving(true);
    setErrors({});
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, links }),
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401) return router.refresh();
      if (!response.ok) {
        setErrors(body?.errors ?? {});
        throw new Error(body?.error ?? t('تعذر حفظ الإعدادات.', 'Settings couldn’t be saved.'));
      }
      apply(body);
      toast.success(t('حُفظت الإعدادات.', 'Settings saved.'));
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : t('تعذر حفظ الإعدادات.', 'Settings couldn’t be saved.'));
    } finally {
      setSaving(false);
    }
  }

  async function upload(list: FileList | null) {
    for (const file of Array.from(list ?? [])) {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!MEMORY_EXTENSIONS.includes(extension)) {
        toast.error(t(`«${file.name}»: الملفات المقبولة PDF وWord وExcel وPowerPoint والنصوص.`, `“${file.name}”: accepted files are PDF, Word, Excel, PowerPoint and text.`));
        continue;
      }
      if (file.size > MEMORY_MAX_BYTES) {
        toast.error(t(`«${file.name}» أكبر من 20 ميغابايت.`, `“${file.name}” is larger than 20 MB.`));
        continue;
      }
      setUploading(file.name);
      const scan = extension === 'pdf' ? await scannedPdfText(file, label => setUploading(`${file.name}: ${label}`), locale) : null;
      setUploading(file.name);
      const body = new FormData();
      body.set('file', file);
      if (scan) body.set('text', scan.text);
      const response = await fetch('/api/settings/files', { method: 'POST', body }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (response?.ok) {
        setFiles(previous => [data as MemoryFileRow, ...previous]);
        if ((data as MemoryFileRow).searchable === false) toast.error(t(`حُفظ «${file.name}»، لكنه PDF لم يُقرأ نصه (محمي بكلمة مرور أو مسح غير واضح)، فلن يقرأ نجم منه. ارفع نسخة أوضح أو نسخة نصية.`, `“${file.name}” was saved, but its text could not be read (password-protected or an unclear scan), so Najem cannot read from it. Upload a clearer or a text version.`));
        else toast.success(scan ? scannedNote(file.name, scan, locale) : t(`أُضيف «${file.name}» إلى ذاكرة المنشأة.`, `“${file.name}” added to your organisation memory.`));
      } else toast.error(data?.error ?? t(`تعذر رفع «${file.name}».`, `“${file.name}” couldn’t be uploaded.`));
    }
    setUploading(null);
  }

  async function remove(file: MemoryFileRow) {
    const response = await fetch(`/api/settings/files/${file.id}`, { method: 'DELETE' }).catch(() => null);
    if (response?.ok) {
      setFiles(previous => previous.filter(f => f.id !== file.id));
      toast.success(t(`حُذف «${file.name}».`, `“${file.name}” deleted.`));
    } else toast.error(t('تعذر حذف الملف.', 'The file couldn’t be deleted.'));
  }

  if (loadError) {
    return (
      <NeuroCard inset className="flex items-center gap-3 text-sm text-amber-300" role="alert">
        <span className="min-w-0 flex-1">{loadError}</span>
        <NeuroButton onClick={load} className="min-h-8 px-3 py-1 text-xs">{t('إعادة المحاولة', 'Try again')}</NeuroButton>
      </NeuroCard>
    );
  }
  if (!form) return <Loader2 className="mx-auto h-6 w-6 animate-spin text-mist" aria-label={t('جارٍ التحميل', 'Loading')} />;

  const field = (name: Field, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      <NeuroInput
        value={form[name]}
        onChange={event => setForm({ ...form, [name]: event.target.value })}
        aria-invalid={Boolean(errors[name])}
        {...props}
      />
      {errors[name] && <span className="text-xs text-red-300">{errors[name][0]}</span>}
    </label>
  );

  return (
    <div className="flex flex-col gap-6">
      <NeuroCard className="flex flex-col gap-5">
        <h2 className="text-base font-bold">{t('بيانات المنشأة', 'Organisation details')}</h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          {field('organization_name', t('اسم المنشأة', 'Organisation name'), { maxLength: 255 })}
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            <span className="font-medium">{t('الإمارة', 'Emirate')}</span>
            <select
              value={form.emirate}
              onChange={event => setForm({ ...form, emirate: event.target.value })}
              className="min-h-11 rounded-2xl bg-night/60 px-4 text-sm text-ink shadow-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="">{t('اختر الإمارة', 'Choose an emirate')}</option>
              {Object.entries(EMIRATES).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          {field('trade_license', t('رقم الرخصة التجارية', 'Trade licence number'), { maxLength: 64, dir: 'ltr' })}
          {field('trn', t('الرقم الضريبي (15 رقماً)', 'Tax registration number (15 digits)'), { maxLength: 15, inputMode: 'numeric', dir: 'ltr' })}
        </div>
      </NeuroCard>

      <NeuroCard className="flex flex-col gap-5">
        <div>
          <h2 className="text-base font-bold">{t('التواصل', 'Contact')}</h2>
          <p className="mt-1 text-xs text-mist">
            {t(
              'تصل إليها طلبات الموافقة والإشعارات. اكتب الرقم كما تعرفه: 050 123 4567.',
              'Approval requests and notifications go here. Write the number the way you know it: 050 123 4567.',
            )}
          </p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          {field('contact_name', t('اسم المسؤول', 'Contact person'), { maxLength: 255 })}
          {field('email', t('البريد الإلكتروني', 'Email'), { type: 'email', dir: 'ltr', autoComplete: 'email' })}
          {field('phone', t('الهاتف', 'Phone'), { type: 'tel', dir: 'ltr', autoComplete: 'tel' })}
          {field('whatsapp', t('واتساب', 'WhatsApp'), { type: 'tel', dir: 'ltr' })}
        </div>
      </NeuroCard>

      <NeuroCard className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-bold">{t('روابط الملفات والمجلدات', 'File and folder links')}</h2>
          <p className="mt-1 text-xs leading-6 text-mist">
            {t(
              'مجلداتك على Google Drive أو OneDrive أو SharePoint أو Dropbox، أو مجلد مشترك على شبكة الشركة. تُحفظ كمراجع لوكلاء نجم؛ قراءة محتواها مباشرة تحتاج ربط الحساب، وهو غير متاح بعد.',
              'Your folders on Google Drive, OneDrive, SharePoint or Dropbox, or a shared folder on your company network. They are saved as references for Najem’s agents; reading their contents directly needs the account to be connected, which isn’t available yet.',
            )}
          </p>
        </div>
        {links.length === 0 && <p className="text-sm text-mist">{t('لا توجد روابط بعد.', 'No links yet.')}</p>}
        <ul className="flex flex-col gap-3">
          {links.map((link, index) => (
            <li key={index} className="grid grid-cols-[minmax(0,1fr)] items-start gap-2 rounded-2xl p-3 shadow-raised-sm sm:grid-cols-[10rem_12rem_minmax(0,1fr)_auto]">
              <select
                aria-label={t('نوع الرابط', 'Link type')}
                value={link.kind}
                onChange={event => setLinks(links.map((l, i) => (i === index ? { ...l, kind: event.target.value as LinkKind } : l)))}
                className="min-h-11 rounded-2xl bg-night/60 px-3 text-sm text-ink shadow-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {LINK_KINDS.map(kind => (
                  <option key={kind} value={kind}>{LINK_KIND[kind]}</option>
                ))}
              </select>
              <NeuroInput
                aria-label={t('اسم الرابط', 'Link name')}
                placeholder={t('مثال: العقود', 'e.g. Contracts')}
                maxLength={80}
                value={link.label}
                onChange={event => setLinks(links.map((l, i) => (i === index ? { ...l, label: event.target.value } : l)))}
              />
              <div className="flex min-w-0 flex-col gap-1">
                <NeuroInput
                  aria-label={t('الرابط', 'Link')}
                  dir="ltr"
                  placeholder={PLACEHOLDER[link.kind]}
                  value={link.url}
                  aria-invalid={Boolean(errors[`links.${index}.url`])}
                  onChange={event => setLinks(links.map((l, i) => (i === index ? { ...l, url: event.target.value } : l)))}
                />
                {errors[`links.${index}.url`] && <span className="text-xs text-red-300">{errors[`links.${index}.url`][0]}</span>}
              </div>
              <NeuroButton
                onClick={() => setLinks(links.filter((_, i) => i !== index))}
                aria-label={t(`إزالة الرابط ${index + 1}`, `Remove link ${index + 1}`)}
                className="h-11 w-11 px-0"
              >
                <X className="h-4 w-4" />
              </NeuroButton>
            </li>
          ))}
        </ul>
        <NeuroButton onClick={() => setLinks([...links, { kind: 'google_drive', label: '', url: '' }])} disabled={links.length >= 20} className="self-start">
          <Plus className="h-4 w-4" />
          {t('إضافة رابط', 'Add link')}
        </NeuroButton>
      </NeuroCard>

      <div className="flex justify-end">
        <NeuroButton tone="primary" onClick={save} disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {t('حفظ الإعدادات', 'Save settings')}
        </NeuroButton>
      </div>

      <NeuroCard className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="me-auto text-base font-bold">{t('ذاكرة المنشأة', 'Organisation memory')}</h2>
          <span className="text-xs tabular-nums text-mist">{t(`${files.length} / 50 ملفاً`, `${files.length} / 50 files`)}</span>
        </div>
        <p className="text-xs leading-6 text-mist">
          {t(
            'سياساتك وقوائم الأسعار والنماذج والعقود المعتمدة. يبحث فيها نجم بوت عند الإجابة. تُحفظ على الخادم في مكان خاص، ولا تُنشر.',
            'Your policies, price lists, templates and approved contracts. Najem Bot searches them when it answers. They are kept in a private place on the server and never published.',
          )}
        </p>
        <div
          onDragOver={event => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            upload(event.dataTransfer.files);
          }}
          className={`flex flex-col items-center gap-3 rounded-2xl border border-dashed p-6 text-center text-sm ${dragging ? 'border-accent bg-accent/5' : 'border-tint/15'}`}
        >
          <FolderOpen className="h-6 w-6 text-mist" aria-hidden />
          <span className="text-mist">{t('اسحب الملفات إلى هنا أو', 'Drag files here or')}</span>
          <NeuroButton onClick={() => picker.current?.click()} disabled={Boolean(uploading)}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading ? t(`جارٍ رفع «${uploading}»`, `Uploading “${uploading}”`) : t('اختر ملفات', 'Choose files')}
          </NeuroButton>
          <span className="text-xs text-mist">{t('PDF وWord وExcel وPowerPoint والنصوص، حتى 20 ميغابايت للملف.', 'PDF, Word, Excel, PowerPoint and text, up to 20 MB a file.')}</span>
          <input
            ref={picker}
            type="file"
            multiple
            accept={MEMORY_EXTENSIONS.map(e => `.${e}`).join(',')}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={event => {
              upload(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
        {files.length > 0 && (
          <ul className="flex flex-col gap-2">
            {files.map(file => (
              <li key={file.id} className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm shadow-raised-sm">
                <FileText className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0 flex-1 truncate" dir="auto">{file.name}</span>
                <span className="hidden shrink-0 text-xs tabular-nums text-mist sm:inline">{size(file.size, en)}</span>
                <span className="hidden shrink-0 text-xs text-mist md:inline">{file.created_at ? DATE.format(new Date(file.created_at)) : ''}</span>
                <a
                  href={`/api/settings/files/${file.id}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mist hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label={t(`تنزيل ${file.name}`, `Download ${file.name}`)}
                >
                  <Download className="h-4 w-4" aria-hidden />
                </a>
                <button
                  type="button"
                  onClick={() => remove(file)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mist hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label={t(`حذف ${file.name}`, `Delete ${file.name}`)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </NeuroCard>
    </div>
  );
}
