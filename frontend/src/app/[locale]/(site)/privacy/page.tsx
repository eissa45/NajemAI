import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SceneBackdrop } from '@/components/landing/desert/Scene';
import { indexable } from '@/lib/seo/site';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: tr(locale, 'سياسة الخصوصية', 'Privacy policy'),
    description: tr(
      locale,
      'ما الذي يحفظه نجم للذكاء الاصطناعي من بياناتك، وأين يُحفظ، ومع من يُشارك، وكيف تطلب حذفه.',
      'What Najem AI keeps of your data, where it is kept, who it is shared with, and how to ask for it to be deleted.',
    ),
    ...indexable(locale, '/privacy'),
  };
}

const UPDATED = '12 ديسمبر 2026';
const UPDATED_EN = '12 December 2026';
const CONTACT = 'admin@najemai.ae';

/** Plain statement of what the app stores. Keep it in step with the code (and both languages) when storage changes. */
export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const english = locale === 'en';
  return (
    <article dir={english ? 'ltr' : 'rtl'} lang={english ? 'en' : 'ar'} className="mx-auto my-10 w-[min(46rem,calc(100%-1.5rem))] rounded-panel bg-night/80 px-5 py-10 shadow-raised backdrop-blur-md sm:my-16 sm:px-10 sm:py-14">
      {/* Night over the dunes, behind a page made for reading. */}
      <SceneBackdrop scene="privacy" />
      {english ? <English /> : <Arabic />}
    </article>
  );
}

function Arabic() {
  return (
    <>
      <h1 className="text-balance text-3xl font-semibold leading-[1.4] tracking-tight sm:text-4xl">سياسة الخصوصية</h1>
      <p className="mt-3 text-sm text-mist">آخر تحديث: {UPDATED}</p>
      <p className="mt-8 text-pretty text-base leading-8 text-ink/90">
        توضّح هذه الصفحة ما الذي يحفظه نجم للذكاء الاصطناعي على الموقع najemai.ae عند استخدامك له، وأين يُحفظ، ومع من
        يُشارك، وكيف تطلب تصحيحه أو حذفه.
      </p>

      <Section title="بيانات حسابك">
        <p>عند إنشاء حساب نحفظ اسمك وبريدك الإلكتروني وكلمة مرورك في صورة مشفّرة لا تُقرأ، ووقت آخر دخول لك.</p>
        <p>
          عند الدخول بحساب Google نستلم من Google اسمك وبريدك الإلكتروني ورقم تعريف حسابك لديها، ولا نستلم كلمة مرورك ولا
          نطّلع على بريدك أو ملفاتك أو جهات اتصالك.
        </p>
      </Section>

      <Section title="المحادثات">
        <p>
          نص محادثاتك يُحفظ في متصفحك على جهازك، ولا نحفظه في قاعدة بياناتنا. ما نسجّله على الخادم عن كل رسالة هو بيانات
          تشغيلية فقط: نوع الطلب، والنموذج الذي أجاب، وعدد المرفقات والمصادر، والوكلاء المشاركون، ومدة الاستجابة.
        </p>
        <p>
          لإنتاج الإجابة يُرسَل نص رسالتك ومرفقاتها إلى مزوّد نموذج الذكاء الاصطناعي الذي يعالج الطلب: Anthropic أو
          OpenAI أو Google. قبل الإرسال نُخفي ما يرد في النص من أرقام الهوية الإماراتية والحسابات المصرفية (IBAN) وبطاقات
          الدفع والهواتف المتحركة وعناوين البريد. هذه الشركات تعالج النص على خوادمها خارج دولة الإمارات وفق سياساتها.
        </p>
      </Section>

      <Section title="مسار بياناتك">
        <ul className="list-disc space-y-2 pr-5">
          <li>
            <strong className="font-semibold text-ink">ما نُخفيه دائماً</strong> قبل أن يغادر النص خادمنا: رقم الهوية
            الإماراتية، ورقم الحساب المصرفي (IBAN)، ورقم بطاقة الدفع (تبقى آخر أربعة أرقام)، ورقم الهاتف المتحرك، وعنوان البريد.
          </li>
          <li>
            <strong className="font-semibold text-ink">ما لا نُخفيه</strong>: الأسماء، والرواتب والمبالغ، والرقم الضريبي
            للمورّدين، لأن الإجابة تحتاجها. إن كان في سؤالك ما لا تريد أن يخرج، فعّل «حساس».
          </li>
          <li>
            <strong className="font-semibold text-ink">المحادثة العادية</strong> تذهب بعد الإخفاء إلى أحد نماذج الذكاء
            الاصطناعي السحابية المذكورة أعلاه.
          </li>
          <li>
            <strong className="font-semibold text-ink">عند تفعيل «حساس»</strong> بجانب مربع الكتابة، لا يُرسل السؤال إلى
            أي نموذج لغوي، وتأتي الإجابة من مقتطفات ملفاتك فقط.
          </li>
          <li>
            <strong className="font-semibold text-ink">الأسئلة القانونية</strong> تُجاب من ملفات منشأتك وذاكرتها عبر النماذج
            السحابية نفسها، بعد الإخفاء نفسه. ولإبقائها على خادمنا فعّل «حساس».
          </li>
          <li>
            <strong className="font-semibold text-ink">نص المحادثات</strong> يبقى في متصفحك، ولا نحفظه على خادمنا.
          </li>
        </ul>
      </Section>

      <Section title="بيانات شركتك وملفاتها">
        <p>
          ما تدخله في صفحة الإعدادات يُحفظ على خادمنا: اسم الشركة، واسم المسؤول، وأرقام الهاتف وواتساب، والبريد،
          والإمارة، ورقم الرخصة التجارية، والرقم الضريبي، وروابط المجلدات التي تضيفها.
        </p>
        <p>
          وما تدخله في إعدادات حسابك يُحفظ على خادمنا كذلك: رقم هاتفك، واسمك في تيليجرام، وبريد المراسلة، ورابط
          الذاكرة المؤسسية، والباقة التي اشتركت فيها وتاريخ نهايتها، وبريد كل مستخدم تضيفه إلى باقتك. وسير العمل الذي تحفظه يُخزَّن وصفه بعد إخفاء
          أرقام الهوية والحسابات المصرفية منه، ولك تعديله أو حذفه من الإعدادات.
        </p>
        <p>
          عند الدفع عن باقة تنتقل إلى صفحة الدفع لدى Ziina، وهي من تعالج بيانات بطاقتك؛ لا تمر هذه البيانات بخوادمنا ولا
          نحفظها. ما نحفظه عن الدفعة هو الباقة والمبلغ وتاريخها وحالتها ورقمها المرجعي لدى Ziina.
        </p>
        <p>الملفات التي ترفعها ليستعين بها الوكلاء تُحفظ على خادمنا مع اسمها وحجمها إلى أن تحذفها أو تطلب حذفها.</p>
      </Section>

      <Section title="فواتير المشتريات">
        <p>
          عند تدقيق فاتورة نحفظ اسم المورّد ورقمه الضريبي ورقم الفاتورة وتاريخها وبنودها ومبالغها وقرار الاعتماد
          والقيود المحاسبية. الملاحظات تُحفظ بعد إخفاء أرقام الهوية والحسابات المصرفية منها.
        </p>
        <p>
          إذا فُعّلت تنبيهات الاعتماد عبر واتساب، تُرسَل إلى رقم المسؤول رسالة فيها مرجع الفاتورة واسم المورّد مخفياً
          جزئياً والإجمالي فقط، دون الرقم الضريبي أو الحساب المصرفي أو البنود.
        </p>
        <p>
          إذا ربطت حسابك بـ Zoho Books، يُرسل نجم إليه كل فاتورة مرحّلة قيدَ يومية فيه التاريخ ومرجع نجم واسم المورّد
          ورقم الفاتورة والمبالغ والحسابات التي اخترتها، دون الرقم الضريبي أو البنود. نحفظ صلاحية الربط مشفّرة على خادمنا،
          وتُسحب من Zoho حين تفصل الربط. ما يصل إلى Zoho يخضع لسياسة الخصوصية لديه.
        </p>
        <p>
          إذا ربطت حسابك بنظام نقاط البيع Foodics، يقرأ نجم منه الطلبات المغلقة ويحفظ لكل يوم عمل عددها ومجموع المبيعات
          قبل الضريبة وضريبة المخرجات والإجمالي فقط، دون أسماء العملاء أو بياناتهم أو بنود الطلبات. لا يغيّر نجم شيئاً في Foodics.
          نحفظ صلاحية الربط مشفّرة على خادمنا، ونحذفها مع المبيعات المحفوظة حين تفصل الربط.
        </p>
      </Section>

      <Section title="الرواتب ونظام حماية الأجور">
        <p>
          إذا أضفت موظفيك في بطاقة الرواتب، نحفظ رقم المنشأة لدى وزارة الموارد البشرية ورمز توجيه بنكها، ولكل موظف اسمه
          ورقمه الشخصي لدى الوزارة ورمز توجيه بنكه وحسابه أو الآيبان وراتبه الأساسي وبدلاته الثابتة.
        </p>
        <p>
          الرقم الشخصي والحساب يُحفظان مشفّرين على خادمنا، ولا يظهر منهما في الصفحة إلا آخر أربعة أرقام. يظهران كاملين
          داخل ملف الرواتب (SIF) الذي تنزّله أنت لترفعه إلى بنكك فقط، ولا نحفظ هذا الملف على الخادم. كل حساب يرى موظفيه هو فقط.
        </p>
        <p>
          حين تسأل نجم بوت عن الرواتب، يصل إلى مزوّد النموذج عدد الموظفين ومجموع رواتبهم الثابتة فقط، دون الأسماء أو راتب
          كل موظف أو الأرقام الشخصية أو الحسابات.
        </p>
        <p>تُحذف بيانات الموظف حين تحذفه، وتُحذف كل بيانات الرواتب مع حسابك.</p>
      </Section>

      <Section title="ملفات تعريف الارتباط">
        <p>
          نستخدم ملف تعريف ارتباط واحداً لإبقائك مسجّل الدخول، وتنتهي صلاحيته بعد ثماني ساعات، وملفاً مؤقتاً مدته عشر
          دقائق أثناء الدخول بحساب Google. لا نستخدم ملفات تتبّع إعلانية ولا أدوات تحليل زيارات من أطراف أخرى.
        </p>
      </Section>

      <Section title="مع من نشارك بياناتك">
        <p>لا نبيع بياناتك ولا نشاركها لأغراض إعلانية. تصل بياناتك إلى الجهات التالية فقط، وبقدر ما يلزم لتشغيل الخدمة:</p>
        <ul className="list-disc space-y-2 pr-5">
          <li>مزوّدو نماذج الذكاء الاصطناعي المذكورون أعلاه، لمعالجة نص الطلب.</li>
          <li>Google، عند اختيارك الدخول بحساب Google.</li>
          <li>شركة الاستضافة التي تعمل عليها خوادم الموقع.</li>
          <li>الجهات الرسمية إذا ألزمنا القانون بذلك.</li>
        </ul>
      </Section>

      <Section title="مدة الحفظ والحذف">
        <p>
          نحتفظ ببيانات حسابك وشركتك ما دام حسابك قائماً. لك أن تحذف حسابك بنفسك من صفحة الإعدادات: يُحذف فوراً
          ونهائياً مع بيانات التواصل والباقة وسير العمل المحفوظ، وتُمسح محادثاتك من المتصفح الذي حذفت منه. سجلات
          المنشأة المشتركة، كفواتير الشراء وملفاتها، تبقى للمنشأة، وسجلات مدفوعاتك تبقى للأغراض المحاسبية. ولطلب نسخة من بياناتك أو تصحيحها، أو لحذف ما
          بقي منها، راسلنا على العنوان أدناه من البريد المسجّل في حسابك.
        </p>
      </Section>

      <Section title="حقوقك">
        <p>
          لك أن تطلب الاطلاع على بياناتك الشخصية، وتصحيحها، وحذفها، وإيقاف معالجتها، وفق قانون حماية البيانات
          الشخصية في دولة الإمارات (المرسوم بقانون اتحادي رقم 45 لسنة 2021).
        </p>
      </Section>

      <Section title="تعديل هذه السياسة">
        <p>إذا تغيّر ما نحفظه أو من نشاركه معه، نحدّث هذه الصفحة ونغيّر التاريخ في أعلاها.</p>
      </Section>

      <Section title="التواصل معنا">
        <p>
          لأي سؤال أو طلب يخص بياناتك:{' '}
          <a href={`mailto:${CONTACT}`} dir="ltr" className="text-accent underline underline-offset-4 hover:no-underline">
            {CONTACT}
          </a>
        </p>
      </Section>
    </>
  );
}

function English() {
  return (
    <>
      <h1 className="text-balance text-3xl font-semibold leading-[1.4] tracking-tight sm:text-4xl">Privacy policy</h1>
      <p className="mt-3 text-sm text-mist">Last updated: {UPDATED_EN}</p>
      <p className="mt-8 text-pretty text-base leading-8 text-ink/90">
        This page explains what Najem AI keeps on the najemai.ae website when you use it, where it is kept, who it is
        shared with, and how to ask for it to be corrected or deleted.
      </p>

      <Section title="Your account details">
        <p>When you create an account, we keep your name, your email address, your password in an encrypted form that cannot be read, and the time you last signed in.</p>
        <p>
          When you sign in with Google, we receive your name, your email address and your Google account ID from Google. We do not
          receive your password, and we do not see your email, files or contacts.
        </p>
      </Section>

      <Section title="Chats">
        <p>
          The text of your chats is kept in the browser on your device, not in our database. What we record on the server for each
          message is operational data only: the type of request, the model that answered, the number of attachments and sources, the
          agents involved, and the response time.
        </p>
        <p>
          To produce an answer, the text of your message and its attachments are sent to the AI model provider that handles the
          request: Anthropic, OpenAI or Google. Before sending, we mask any Emirates ID numbers, bank account numbers (IBAN),
          payment card numbers, mobile numbers and email addresses in the text. These companies process the text on their servers
          outside the UAE under their own policies.
        </p>
      </Section>

      <Section title="Where your data goes">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-ink">Always masked</strong> before text leaves our server: Emirates ID numbers,
            bank account numbers (IBAN), payment card numbers (the last four digits stay), mobile numbers and email addresses.
          </li>
          <li>
            <strong className="font-semibold text-ink">Not masked</strong>: names, salaries and amounts, and suppliers’ tax
            registration numbers, because the answer needs them. If your question holds something that must not leave, turn on
            “Sensitive”.
          </li>
          <li>
            <strong className="font-semibold text-ink">An ordinary chat</strong> goes, after masking, to one of the cloud AI models
            named above.
          </li>
          <li>
            <strong className="font-semibold text-ink">With “Sensitive” on</strong>, beside the message box, the question is not
            sent to any language model, and the answer comes from excerpts of your files only.
          </li>
          <li>
            <strong className="font-semibold text-ink">Legal questions</strong> are answered from your organisation’s files and
            memory through the same cloud models, after the same masking. To keep one on our server, turn on “Sensitive”.
          </li>
          <li>
            <strong className="font-semibold text-ink">The text of your chats</strong> stays in your browser; we do not keep it on
            our server.
          </li>
        </ul>
      </Section>

      <Section title="Your company’s details and files">
        <p>
          What you enter on the settings page is kept on our server: the company name, the contact person’s name, phone and
          WhatsApp numbers, email, emirate, trade licence number, tax registration number, and the folder links you add.
        </p>
        <p>
          What you enter in your account settings is also kept on our server: your phone number, your Telegram username, your
          contact email, your organisation memory link, the plan you subscribed to and its end date, and the email of each user you
          add to your plan. For workflows you save, we store the description after masking Emirates ID and bank account numbers in
          it; you can edit or delete them in settings.
        </p>
        <p>
          When you pay for a plan, you go to Ziina’s payment page, and Ziina processes your card details; they do not pass through
          our servers and we do not keep them. What we keep about the payment is the plan, the amount, its date, its status and its
          Ziina reference number.
        </p>
        <p>Files you upload for the agents to use are kept on our server, with their name and size, until you delete them or ask us to delete them.</p>
      </Section>

      <Section title="Purchase invoices">
        <p>
          When an invoice is checked, we keep the supplier’s name and tax registration number, the invoice number and date, its
          line items and amounts, the approval decision, and the accounting entries. Notes are kept after masking Emirates ID and
          bank account numbers in them.
        </p>
        <p>
          If approval alerts on WhatsApp are turned on, the contact person’s number receives a message with only the invoice
          reference, the supplier’s name partly masked, and the total, without the tax registration number, bank account or line
          items.
        </p>
        <p>
          If you link your account to Zoho Books, Najem sends it each posted invoice as a journal with the date, Najem’s
          reference, the supplier’s name, the invoice number, the amounts and the accounts you chose, without the tax
          registration number or line items. The permission is kept encrypted on our server and withdrawn from Zoho when you
          disconnect. What reaches Zoho is governed by Zoho’s own privacy policy.
        </p>
        <p>
          If you link your Foodics point of sale, Najem reads its closed orders and keeps, for each business day, only their
          count, sales before VAT, output VAT and the total, without customers’ names, details or order lines. Najem changes
          nothing in Foodics. The permission is kept encrypted on our server and deleted, with the kept sales, when you
          disconnect.
        </p>
      </Section>

      <Section title="Payroll and WPS">
        <p>
          If you add your employees in the payroll card, we keep your establishment’s MOHRE number and your bank’s routing code,
          and for each employee their name, MOHRE person number, their bank’s routing code, their account or IBAN, basic salary
          and fixed allowances.
        </p>
        <p>
          The person number and the account are kept encrypted on our server, and only their last four digits are shown on the
          page. They appear in full only inside the salary file (SIF) that you download to upload to your bank, and we do not
          keep that file on the server. Each account sees only its own employees.
        </p>
        <p>
          When you ask Najem Bot about payroll, the model provider receives only the number of employees and their total fixed
          pay, without names, individual salaries, person numbers or accounts.
        </p>
        <p>An employee’s data is deleted when you remove them, and all payroll data is deleted with your account.</p>
      </Section>

      <Section title="Cookies">
        <p>
          We use one cookie to keep you signed in, which expires after eight hours, and a temporary cookie that lasts ten minutes
          while you sign in with Google. We do not use advertising tracking cookies or third-party analytics tools.
        </p>
      </Section>

      <Section title="Who we share your data with">
        <p>We do not sell your data or share it for advertising. Your data reaches only the following parties, and only as far as needed to run the service:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>The AI model providers named above, to process the text of your request.</li>
          <li>Google, when you choose to sign in with Google.</li>
          <li>The hosting company whose servers run the website.</li>
          <li>Government authorities, if the law requires us to.</li>
        </ul>
      </Section>

      <Section title="How long we keep data, and deletion">
        <p>
          We keep your account and company details for as long as your account exists. You can delete your account yourself from
          the settings page: it is deleted immediately and for good, along with your contact details, plan and saved workflows, and
          your chats are cleared from the browser you deleted it from. Shared organisation records, such as purchase invoices and
          their files, stay with the organisation, and records of your payments are kept for accounting purposes. To ask for a copy
          of your data, to correct it, or to delete what remains of it, write to us at the address below from the email registered
          to your account.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can ask to see your personal data, correct it, delete it, and stop its processing, under the UAE Personal Data
          Protection Law (Federal Decree-Law No. 45 of 2021).
        </p>
      </Section>

      <Section title="Changes to this policy">
        <p>If what we keep, or who we share it with, changes, we will update this page and change the date at the top.</p>
      </Section>

      <Section title="Contact us">
        <p>
          For any question or request about your data:{' '}
          <a href={`mailto:${CONTACT}`} dir="ltr" className="text-accent underline underline-offset-4 hover:no-underline">
            {CONTACT}
          </a>
        </p>
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold leading-9">{title}</h2>
      <div className="mt-3 space-y-4 text-pretty text-base leading-8 text-ink/85">{children}</div>
    </section>
  );
}
