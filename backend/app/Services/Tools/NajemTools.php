<?php

namespace App\Services\Tools;

use App\Models\FoodicsConnection;
use App\Models\PayrollEmployee;
use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Services\DailyClosings;
use App\Services\FoodCost;
use App\Services\FoodicsPos;
use App\Services\GovSources\UaeSources;
use App\Services\Payroll\PayrollAccess;
use App\Services\PlanLimits;
use App\Services\Tools\Registry\RoleRouter;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolRegistry;
use App\Services\Workspace\Workspace;
use Carbon\CarbonImmutable;
use InvalidArgumentException;
use Throwable;

/**
 * Tools the language model calls instead of doing sums in its head: exact UAE calculations, and a
 * read of the account's own invoices. Everything runs on this server; nothing here calls out.
 *
 * Amounts are worked in integer fils (1/100 AED) and returned as strings with two decimals, so the
 * model copies them rather than re-computes them. Each run is recorded for the reply's tool list.
 */
final class NajemTools
{
    /** The line every system prompt carries when the tools are offered. */
    public const PROMPT_AR = 'لديك أدوات حسابية دقيقة (ضريبة القيمة المضافة، مكافأة نهاية الخدمة، ضريبة الشركات، زيادة الإيجار في دبي، رسوم نقل الملكية، المواعيد، صيغة الرقم الضريبي، وملخص فواتير المنشأة، وملخص المبيعات من Foodics أو من إقفال اليوم، وتسجيل إقفال اليوم، وتكلفة الطعام، وملخص إقرار ضريبة القيمة المضافة، وملخص الرواتب). استدعِ الأداة لأي رقم من هذا النوع ولا تحسبه بنفسك، وانقل الأرقام كما أعادتها الأداة. لا تملأ خانة اختيارية بقيمة لم يذكرها المستخدم (تاريخ، إيراد، مدة): اتركها، وإن احتاجها الجواب فاسأله عنها.';

    /** Model rounds that may ask for tools before the answer is required. */
    public const MAX_ROUNDS = 4;

    private const VAT_RATE = 5;

    private const CT_RATE = 9;

    private const CT_THRESHOLD_FILS = 375_000_00;

    private const SBR_REVENUE_LIMIT_FILS = 3_000_000_00;

    // Small Business Relief applies to tax periods ending on or before this date.
    private const SBR_LAST_PERIOD_END = '2026-12-31';

    private const DLD_TRANSFER_PERCENT = 4;

    /** @var list<array{name: string, label_ar: string, label_en: string, input: array, output: array}> */
    private array $calls = [];

    private ?CarbonImmutable $today = null;

    private bool $foodicsLoaded = false;

    private ?FoodicsConnection $foodicsConnection = null;

    private bool $payrollLoaded = false;

    /** The account whose payroll Najem Bot may summarise for this person, or null. */
    private ?int $payrollOwnerId = null;

    /** Whether the account has entered any closing day by hand (looked up once). */
    private ?bool $hasClosings = null;

    private ?bool $isCashier = null;

    /** The person's latest message, for a step that needs their go-ahead in it. */
    private ?string $latest = null;

    /** Najem Bot: the official UAE government sources are offered (directory and page reading). */
    private bool $gov = false;

    /** @var list<array{name: string, url: string, excerpt: string}> official pages read for this answer */
    private array $govPages = [];

    public const GOV_PROMPT_AR = 'أنت «نجم بوت» للمصادر الحكومية الرسمية في دولة الإمارات. لكل سؤال عن قانون أو إجراء أو رسوم أو خدمة حكومية: استدعِ uae_gov_directory لتعرف الجهة الرسمية المختصة، ثم uae_gov_source لقراءة صفحتها الرسمية (رابط https من موقع الجهة نفسها)، وابنِ الجواب على ما قرأته. اذكر بعد كل معلومة اسم الجهة ورابط الصفحة بين قوسين. إن لم تقرأ صفحة رسمية تؤكد المعلومة فقل ذلك صراحة، وأحِل المستخدم إلى رابط الجهة المختصة، ولا تخترع أرقام مواد أو رسوماً أو مدداً.';

    /** What the person wrote in this conversation, when known; digits folded to 0-9. */
    private ?string $heard = null;

    public function __construct(private readonly PlanLimits $limits, private readonly ?int $userId = null, private readonly ?ToolContext $workspace = null) {}

    /**
     * A toolbox for one request; the account's invoices are offered only when the account is known.
     * With $request (what the person asked), the workspace tools of the matching agent roles are
     * offered too (documents, projects, bookings, recordings, speech, media), each checked against
     * the person's permissions in their workspace when it is called.
     */
    public static function for(?int $userId, ?string $request = null, string $source = 'chat', ?int $automationId = null, ?array $roles = null): self
    {
        $workspace = Workspace::ofId($userId);
        $roles ??= $request !== null ? RoleRouter::rolesFor($request) : [];
        $context = $workspace && $roles !== [] ? new ToolContext($workspace, $source, $roles, $automationId) : null;

        return new self(app(PlanLimits::class), $userId, $context);
    }

    /** Offers the official UAE government sources (Najem Bot). */
    public function withGovSources(): self
    {
        $this->gov = true;

        return $this;
    }

    /** @return list<array{name: string, url: string, excerpt: string}> */
    public function govPages(): array
    {
        return $this->govPages;
    }

    /** The prompt line for the workspace tools offered this time, or empty. */
    public function workspacePrompt(): string
    {
        return $this->workspace === null || app(ToolRegistry::class)->available($this->workspace) === [] ? '' : RoleRouter::PROMPT_AR;
    }

    /**
     * What the person wrote, so a tool can tell a date they gave from one the model made up.
     * Without it (a direct call, a test) every input is taken as given.
     */
    public function heard(string $text, ?string $latest = null): self
    {
        $digits = ['٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9'];
        $this->heard = strtr($text, $digits);
        $this->latest = $latest === null ? null : strtr($latest, $digits);

        return $this;
    }

    /**
     * Whether the person's latest message agrees to replace something already saved ("نعم",
     * "استبدل", "عدّل", "yes"). Without the conversation (a direct call, a test) it is taken as yes.
     */
    private function agreed(): bool
    {
        if ($this->latest === null) {
            return true;
        }

        return (bool) preg_match('/نعم|ايوه|أيوه|ايه|إيه|تمام|موافق|استبدل|بدّل|بدل|عدّل|عدل|صحّح|صحح|حدّث|\b(?:yes|yeah|ok|okay|replace|update)\b/iu', $this->latest);
    }

    /** @return list<array{name: string, description: string, parameters: array}> */
    public function definitions(): array
    {
        $number = fn (string $description) => ['type' => 'number', 'description' => $description];
        $date = fn (string $description) => ['type' => 'string', 'description' => $description.' (YYYY-MM-DD)'];

        $tools = [
            [
                'name' => 'uae_vat',
                'description' => 'UAE VAT at 5%: splits an amount into net, VAT and total. Use for any VAT figure instead of computing it yourself.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'amount' => $number('The amount in AED'),
                    'includes_vat' => ['type' => 'boolean', 'description' => 'true when the amount already includes VAT'],
                    'zero_rated' => ['type' => 'boolean', 'description' => 'true for zero-rated or exempt supplies'],
                ], 'required' => ['amount', 'includes_vat']],
            ],
            [
                'name' => 'uae_gratuity',
                'description' => 'End-of-service gratuity under Federal Decree-Law 33 of 2021: 21 days of basic wage a year for the first five years, 30 days a year after, capped at two years of wage, none below one year. Give dates or years of service.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'basic_monthly_salary' => $number('Last basic monthly salary in AED, without allowances'),
                    'start_date' => $date('First working day'),
                    'end_date' => $date('Last working day; today when omitted'),
                    'years_of_service' => $number('Years of service, when the dates are not known'),
                    'unpaid_leave_days' => $number('Unpaid leave days, which do not count as service'),
                ], 'required' => ['basic_monthly_salary']],
            ],
            [
                'name' => 'uae_corporate_tax',
                'description' => 'UAE corporate tax: 0% up to AED 375,000 of taxable income and 9% above, with Small Business Relief for revenue up to AED 3 million in tax periods ending by 31 December 2026. Not for Qualifying Free Zone Persons or Pillar Two groups. Send revenue and period_end only when the person stated them; never guess a tax period.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'taxable_income' => $number('Taxable income for the period in AED'),
                    'revenue' => $number('Revenue for the period in AED, for Small Business Relief'),
                    'small_business_relief' => ['type' => 'boolean', 'description' => 'true when the business elects Small Business Relief'],
                    'period_end' => $date('Last day of the tax period, only if the person stated it'),
                ], 'required' => ['taxable_income']],
            ],
            [
                'name' => 'trn_format_check',
                'description' => 'Checks that a UAE tax registration number (TRN) has the right form: 15 digits. It does not confirm registration; that is done on the FTA website.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'trn' => ['type' => 'string', 'description' => 'The TRN as written'],
                ], 'required' => ['trn']],
            ],
            [
                'name' => 'dubai_rent_increase',
                'description' => 'Largest rent increase allowed in Dubai by the RERA rental index (Decree 43 of 2013), from the current rent and the average market rent for similar units.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'current_annual_rent' => $number('Current annual rent in AED'),
                    'average_market_rent' => $number('Average annual rent for similar units by the RERA index, in AED'),
                ], 'required' => ['current_annual_rent', 'average_market_rent']],
            ],
            [
                'name' => 'dubai_transfer_fee',
                'description' => 'Dubai Land Department transfer fee: 4% of the sale price. Registration and trustee fees are extra and vary.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'sale_price' => $number('Sale price in AED'),
                ], 'required' => ['sale_price']],
            ],
            [
                'name' => 'date_add_days',
                'description' => 'Adds calendar days to a date, for deadlines and notice periods. Says when the result falls on a Saturday or Sunday.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'start_date' => $date('The starting date'),
                    'days' => ['type' => 'integer', 'description' => 'Days to add (negative to go back)'],
                ], 'required' => ['start_date', 'days']],
            ],
        ];

        if ($this->userId !== null) {
            $tools[] = [
                'name' => 'my_purchase_invoices',
                'description' => 'Totals of the purchase invoices this organisation recorded (for a branch cashier, those of their own branches only) in Najem between two dates: count, before VAT, VAT and total, by status. Use it for questions about the organisation\'s own purchases or input VAT.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'from' => $date('First day'),
                    'to' => $date('Last day'),
                ], 'required' => ['from', 'to']],
            ];
            if (! $this->cashier()) {
            $tools[] = [
                'name' => 'vat_return_summary',
                'description' => 'Draft UAE VAT return for one tax period: standard-rated sales and output VAT (from Foodics when linked, else from the daily closings entered in Najem, else the figures the person gives), purchases and input VAT from the organisation\'s posted purchase invoices, the net VAT payable or refundable, and the filing deadline (28 days after the period ends). Use it for any question about a VAT return, VAT due or VAT payable.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'from' => $date('First day of the tax period'),
                    'to' => $date('Last day of the tax period'),
                    'sales_before_vat' => $number('Standard-rated sales before VAT for the period in AED, only when the person states them'),
                    'output_vat' => $number('Output VAT charged on those sales in AED, only when the person states it'),
                ], 'required' => ['from', 'to']],
            ];
            }
            // Payroll is the plan holder's, and a member's only when given the payroll task.
            if (($payroll = $this->payrollOwner()) !== null && PayrollEmployee::query()->where('user_id', $payroll)->where('active', true)->exists()) {
                $tools[] = [
                    'name' => 'my_payroll_summary',
                    'description' => 'This organisation\'s payroll as kept in Najem: the number of active employees and their total monthly fixed pay (basic and allowances), before variable pay and unpaid leave. Use it for questions about salaries, the wage bill or WPS. It never gives names, individual salaries, bank accounts or ID numbers; for one employee\'s pay, send the person to the Payroll and WPS page in the Work menu.',
                    'parameters' => ['type' => 'object', 'properties' => (object) []],
                ];
            }
            if ($this->foodics() === null) {
                $tools[] = [
                    'name' => 'record_daily_closing',
                    'description' => 'Saves one business day\'s sales from the till\'s end-of-day (Z) report, as the person states them: the total with VAT, and optionally the VAT, the number of orders, and cash and card. A day already saved is replaced only after the person agrees. Use it only when the person gives the day\'s figures and asks to record them; never make figures up.',
                    'parameters' => ['type' => 'object', 'properties' => [
                        'date' => $date('The business day; leave out for today'),
                        'total_with_vat' => $number('The day\'s sales including VAT in AED, as the person gave it'),
                        'vat' => $number('The VAT in that total in AED, only if the person gave it'),
                        'orders' => ['type' => 'integer', 'description' => 'Number of orders or receipts, only if given'],
                        'cash' => $number('Cash taken in AED, only if given'),
                        'card' => $number('Card payments in AED, only if given'),
                        'branch' => ['type' => 'string', 'description' => 'The branch name as the person said it; needed when the account has more than one branch'],
                        'replace' => ['type' => 'boolean', 'description' => 'True only when the day already has a closing and the person said yes to replacing it'],
                    ], 'required' => ['total_with_vat']],
                ];
            }
            if ($this->foodics() !== null || $this->closings()) {
                $tools[] = [
                    'name' => 'my_food_cost',
                    'description' => 'Food cost of this organisation between two dates: posted purchases before VAT (less the suppliers the owner left out, such as rent) as a percentage of sales before VAT, for the whole account and per branch, with purchases not tied to a branch. Use it for questions about food cost, cost of goods, purchase-to-sales ratio or which branch costs most.',
                    'parameters' => ['type' => 'object', 'properties' => [
                        'from' => $date('First day'),
                        'to' => $date('Last day'),
                    ], 'required' => ['from', 'to']],
                ];
                $tools[] = [
                    'name' => 'my_sales_summary',
                    'description' => 'Sales of this organisation between two business dates, from its Foodics point of sale when linked, else from the days entered as daily closings: orders, sales before VAT, output VAT and total, and the days with no figures. Use it for questions about the organisation\'s own sales, revenue or output VAT, and with my_purchase_invoices for a VAT return.',
                    'parameters' => ['type' => 'object', 'properties' => [
                        'from' => $date('First business day'),
                        'to' => $date('Last business day'),
                    ], 'required' => ['from', 'to']],
                ];
            }
        }

        if ($this->gov) {
            $tools[] = [
                'name' => 'uae_gov_directory',
                'description' => 'Official UAE government entities (federal and each emirate) that answer a question, with their official site. Call first for any question about UAE law, a government procedure, fee, licence, visa, labour, tax or service.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'question' => ['type' => 'string', 'description' => 'The topic, in the words of the question (Arabic or English)'],
                ], 'required' => ['question']],
            ];
            $tools[] = [
                'name' => 'uae_gov_source',
                'description' => 'Reads an official UAE government web page (https, on an entity site from uae_gov_directory, such as u.ae, uaelegislation.gov.ae, tax.gov.ae, mohre.gov.ae, dubailand.gov.ae) and returns its text. Base the answer on it and cite the url.',
                'parameters' => ['type' => 'object', 'properties' => [
                    'url' => ['type' => 'string', 'description' => 'Full https address of the official page'],
                ], 'required' => ['url']],
            ];
        }

        if ($this->workspace !== null) {
            foreach (app(ToolRegistry::class)->available($this->workspace) as $spec) {
                $tools[] = $spec->definition();
            }
        }

        return $tools;
    }

    /** Runs a tool and records the call. A bad input comes back as an error the model can read. */
    public function call(string $name, array $input): array
    {
        // Models often fill an optional field with "" or null instead of leaving it out; that means "not given".
        $input = array_filter($input, fn ($value) => $value !== null && ! (is_string($value) && trim($value) === ''));

        $registry = app(ToolRegistry::class);
        if ($this->workspace !== null && ($spec = $registry->get($name)) !== null) {
            // The registry checks permission, cost and limits on every call; the model's input is data.
            $output = $registry->call($this->workspace, $name, $input);
            $this->calls[] = ['name' => $name, 'label_ar' => $spec->labelAr, 'label_en' => $spec->labelEn, 'input' => $input, 'output' => $output];

            return $output;
        }

        try {
            $output = match ($name) {
                'uae_vat' => $this->vat($input),
                'uae_gratuity' => $this->gratuity($input),
                'uae_corporate_tax' => $this->corporateTax($input),
                'trn_format_check' => $this->trn($input),
                'dubai_rent_increase' => $this->rentIncrease($input),
                'dubai_transfer_fee' => $this->transferFee($input),
                'date_add_days' => $this->addDays($input),
                'my_purchase_invoices' => $this->userId !== null ? $this->invoices($input) : ['error' => 'unknown tool'],
                'my_sales_summary' => $this->foodics() !== null || $this->closings() ? $this->sales($input) : ['error' => 'unknown tool'],
                'my_food_cost' => $this->foodics() !== null || $this->closings() ? $this->foodCost($input) : ['error' => 'unknown tool'],
                'record_daily_closing' => $this->userId !== null && $this->foodics() === null ? $this->recordClosing($input) : ['error' => 'unknown tool'],
                'my_payroll_summary' => $this->payrollOwner() !== null ? $this->payroll() : ['error' => 'unknown tool'],
                'vat_return_summary' => $this->userId !== null && ! $this->cashier() ? $this->vatReturn($input) : ['error' => 'unknown tool'],
                'uae_gov_directory' => $this->gov ? ['sources' => app(UaeSources::class)->relevant((string) ($input['question'] ?? ''))] : ['error' => 'unknown tool'],
                'uae_gov_source' => $this->gov ? $this->govPage((string) ($input['url'] ?? '')) : ['error' => 'unknown tool'],
                default => ['error' => 'unknown tool'],
            };
        } catch (ToolInputError $e) {
            $output = ['error' => $e->getMessage()];
        } catch (Throwable) {
            $output = ['error' => 'the tool could not run with this input'];
        }

        if ($name !== '' && ! (isset($output['error']) && $output['error'] === 'unknown tool')) {
            [$ar, $en] = self::LABELS[$name] ?? [$name, $name];
            $this->calls[] = ['name' => $name, 'label_ar' => $ar, 'label_en' => $en, 'input' => $input, 'output' => $output];
        }

        return $output;
    }

    /** @return list<array{name: string, label_ar: string, label_en: string, input: array, output: array}> */
    public function calls(): array
    {
        return $this->calls;
    }

    /**
     * The calls to show the person. A call refused because a figure was missing (the model then
     * asks for it) is left out: nothing was calculated, and a struck-out tool reads as a fault.
     *
     * @return list<array{name: string, label_ar: string, label_en: string, input: array, output: array}>
     */
    public function shownCalls(): array
    {
        return array_values(array_filter(
            $this->calls,
            static fn (array $call) => ! str_contains((string) ($call['output']['error'] ?? ''), self::ASK_PERSON),
        ));
    }

    /** Every refusal for a missing figure says this, so the model asks and the chat hides the call. */
    private const ASK_PERSON = 'ask the person';

    /** For tests: the day the tools treat as today. */
    public function asOf(string $date): self
    {
        $this->today = CarbonImmutable::parse($date)->startOfDay();

        return $this;
    }

    public const LABELS = [
        'uae_vat' => ['حاسبة ضريبة القيمة المضافة', 'VAT calculator'],
        'uae_gratuity' => ['حاسبة مكافأة نهاية الخدمة', 'Gratuity calculator'],
        'uae_corporate_tax' => ['حاسبة ضريبة الشركات', 'Corporate tax calculator'],
        'trn_format_check' => ['فحص صيغة الرقم الضريبي', 'TRN format check'],
        'dubai_rent_increase' => ['حاسبة زيادة الإيجار وفق مؤشر ريرا', 'RERA rent increase'],
        'dubai_transfer_fee' => ['رسوم نقل الملكية في دبي', 'Dubai transfer fee'],
        'date_add_days' => ['حاسبة المواعيد', 'Deadline calculator'],
        'my_purchase_invoices' => ['ملخص فواتير المنشأة', 'Your purchase invoices'],
        'my_sales_summary' => ['ملخص المبيعات', 'Sales summary'],
        'my_food_cost' => ['تكلفة الطعام', 'Food cost'],
        'record_daily_closing' => ['تسجيل إقفال اليوم', 'Daily closing saved'],
        'my_payroll_summary' => ['ملخص الرواتب', 'Payroll summary'],
        'vat_return_summary' => ['ملخص إقرار ضريبة القيمة المضافة', 'VAT return summary'],
        'uae_gov_directory' => ['دليل الجهات الحكومية الرسمية', 'Official UAE entities'],
        'uae_gov_source' => ['قراءة مصدر حكومي رسمي', 'Official UAE source'],
    ];

    /** Reads an official page and keeps it for the answer's source list. */
    private function govPage(string $url): array
    {
        $page = app(UaeSources::class)->fetch($url);
        if (! isset($page['error'])) {
            $name = $page['source'].($page['title'] !== '' ? ' — '.$page['title'] : '');
            if (! in_array($page['url'], array_column($this->govPages, 'url'), true)) {
                $this->govPages[] = ['name' => mb_substr($name, 0, 200), 'url' => $page['url'], 'excerpt' => mb_substr($page['text'], 0, 400)];
            }
        }

        return $page;
    }

    private function vat(array $in): array
    {
        $amount = $this->fils($in, 'amount', positive: true);
        $rate = ($in['zero_rated'] ?? false) ? 0 : self::VAT_RATE;
        if ($in['includes_vat'] ?? false) {
            $net = intdiv($amount * 100 + intdiv(100 + $rate, 2), 100 + $rate);
            $vat = $amount - $net;
            $gross = $amount;
        } else {
            $net = $amount;
            $vat = intdiv($amount * $rate + 50, 100);
            $gross = $net + $vat;
        }

        return ['rate_percent' => $rate, 'net_aed' => $this->aed($net), 'vat_aed' => $this->aed($vat), 'total_aed' => $this->aed($gross)];
    }

    private function gratuity(array $in): array
    {
        $salary = $this->fils($in, 'basic_monthly_salary', positive: true);
        $unpaid = max(0, (int) ($in['unpaid_leave_days'] ?? 0));
        if (isset($in['start_date'])) {
            $start = $this->date($in['start_date'], 'start_date');
            $end = isset($in['end_date']) ? $this->date($in['end_date'], 'end_date') : $this->today();
            if ($end->lt($start)) {
                throw new ToolInputError('end_date is before start_date');
            }
            $days = $start->diffInDays($end) + 1 - $unpaid;
        } elseif (isset($in['years_of_service'])) {
            $days = (int) round(((float) $in['years_of_service']) * 365) - $unpaid;
        } else {
            throw new ToolInputError('give start_date or years_of_service');
        }
        $years = max(0, $days) / 365;
        if ($years < 1) {
            return ['service_years' => round($years, 2), 'gratuity_aed' => '0.00', 'note' => 'No gratuity before one full year of continuous service.'];
        }

        $firstYears = min($years, 5);
        $laterYears = max(0, $years - 5);
        $entitledDays = $firstYears * 21 + $laterYears * 30;
        $daily = $salary / 30;
        $amount = (int) round($entitledDays * $daily);
        $cap = $salary * 24;
        $capped = $amount > $cap;

        return [
            'service_years' => round($years, 2),
            'daily_basic_wage_aed' => $this->aed((int) round($daily)),
            'days_for_first_5_years' => round($firstYears * 21, 2),
            'days_after_5_years' => round($laterYears * 30, 2),
            'gratuity_aed' => $this->aed(min($amount, $cap)),
            'capped_at_two_years_wage' => $capped,
            'note' => 'Basic wage only. Deduct any amount the employee owes; contracts or free zone rules may differ.',
        ];
    }

    private function corporateTax(array $in): array
    {
        $income = $this->fils($in, 'taxable_income', allowNegative: true);
        $periodEnd = isset($in['period_end']) ? $this->date($in['period_end'], 'period_end') : null;
        // A period the person never wrote is the model's guess: it is not used, and the reply says so.
        $guessed = $periodEnd !== null && $this->heard !== null && ! str_contains($this->heard, $periodEnd->format('Y'));
        if ($guessed) {
            $periodEnd = null;
        }
        $period = $periodEnd === null
            ? ['period_end' => 'not stated'] + ($guessed ? ['period_end_ignored' => 'The person did not state a tax period, so the one sent was not used. Do not name a period in the answer.'] : [])
            : ['period_end' => $periodEnd->format('Y-m-d')];

        if ($in['small_business_relief'] ?? false) {
            if (! isset($in['revenue'])) {
                throw new ToolInputError('revenue is needed for Small Business Relief; ask the person for it');
            }
            $revenue = $this->fils($in, 'revenue');
            if ($revenue <= 0) {
                throw new ToolInputError('revenue must be the period\'s real revenue for Small Business Relief; ask the person for it');
            }
            $inTime = $periodEnd === null || $periodEnd->lte(CarbonImmutable::parse(self::SBR_LAST_PERIOD_END));
            if ($revenue <= self::SBR_REVENUE_LIMIT_FILS && $inTime) {
                return ['small_business_relief' => true, 'tax_aed' => '0.00'] + $period + [
                    'note' => $periodEnd === null
                        ? 'Treated as having no taxable income, if the tax period ends on or before 31 December 2026: say this condition and ask the person for the period end. The return must still be filed.'
                        : 'Treated as having no taxable income; the return must still be filed.',
                ];
            }
        }
        $taxable = max(0, $income - self::CT_THRESHOLD_FILS);

        return [
            'small_business_relief' => false,
            'taxed_above_threshold_aed' => $this->aed($taxable),
            'rate_percent' => self::CT_RATE,
            'tax_aed' => $this->aed(intdiv($taxable * self::CT_RATE + 50, 100)),
        ] + $period;
    }

    private function trn(array $in): array
    {
        $digits = preg_replace('/[\s-]/', '', strtr((string) ($in['trn'] ?? ''), ['٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9']));
        $valid = (bool) preg_match('/^\d{15}$/', (string) $digits);

        return [
            'format_valid' => $valid,
            'digits' => strlen((string) $digits),
            'note' => $valid
                ? 'The form is right. Confirm the registration on the FTA website (TRN verification) before relying on it.'
                : 'A UAE TRN has exactly 15 digits.',
        ];
    }

    private function rentIncrease(array $in): array
    {
        $current = $this->fils($in, 'current_annual_rent', positive: true);
        $market = $this->fils($in, 'average_market_rent', positive: true);
        $gap = $market > $current ? ($market - $current) * 100 / $market : 0.0;
        $percent = match (true) {
            $gap <= 10 => 0,
            $gap <= 20 => 5,
            $gap <= 30 => 10,
            $gap <= 40 => 15,
            default => 20,
        };

        // Given in dirhams too, so the model never subtracts the two rents itself.
        $increase = intdiv($current * $percent + 50, 100);

        return [
            'rent_below_market_percent' => round($gap, 2),
            'max_increase_percent' => $percent,
            'max_increase_aed' => $this->aed($increase),
            'max_new_annual_rent_aed' => $this->aed($current + $increase),
            'note' => 'The landlord must give 90 days\' notice before renewal. Applies in Dubai; other emirates have their own rules.',
        ];
    }

    private function transferFee(array $in): array
    {
        $price = $this->fils($in, 'sale_price', positive: true);

        return [
            'fee_percent' => self::DLD_TRANSFER_PERCENT,
            'transfer_fee_aed' => $this->aed(intdiv($price * self::DLD_TRANSFER_PERCENT + 50, 100)),
            'note' => 'Registration, trustee and mortgage fees are added separately and vary.',
        ];
    }

    private function addDays(array $in): array
    {
        $start = $this->date((string) ($in['start_date'] ?? ''), 'start_date');
        $days = (int) ($in['days'] ?? 0);
        if (abs($days) > 3650) {
            throw new ToolInputError('days must be within ten years');
        }
        $end = $start->addDays($days);

        return [
            'date' => $end->toDateString(),
            'weekday' => $end->englishDayOfWeek,
            'falls_on_weekend' => $end->isWeekend(),
            'note' => 'Calendar days. Check whether the law or contract counts working days, and public holidays.',
        ];
    }

    private function invoices(array $in): array
    {
        $from = $this->date((string) ($in['from'] ?? ''), 'from');
        $to = $this->date((string) ($in['to'] ?? ''), 'to');
        $person = User::query()->find($this->userId);
        if ($person === null) {
            return ['count' => 0];
        }
        // A branch cashier sees their branches' invoices only, never the whole account's.
        $rows = app(FoodCost::class)->visible(PurchaseInvoice::query(), $person)
            ->whereBetween('created_at', [$from->startOfDay(), $to->endOfDay()])
            ->selectRaw('status, COUNT(*) as count, COALESCE(SUM(subtotal),0) as subtotal, COALESCE(SUM(vat_total),0) as vat, COALESCE(SUM(grand_total),0) as total')
            ->groupBy('status')
            ->get();

        $by = [];
        foreach ($rows as $row) {
            $by[$row->status] = [
                'count' => (int) $row->count,
                'before_vat_aed' => number_format((float) $row->subtotal, 2, '.', ''),
                'vat_aed' => number_format((float) $row->vat, 2, '.', ''),
                'total_aed' => number_format((float) $row->total, 2, '.', ''),
            ];
        }

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'by_status' => $by,
            'note' => 'posted invoices are in the books; pending_approval ones await management; recoverable input VAT is from posted ones.'
                .($this->cashier() ? ' These are only the invoices of the person\'s own branches: they are a branch cashier and do not see the rest of the account\'s purchases; say so if asked about all purchases.' : ''),
        ];
    }

    /** Monthly fixed pay of the account's active employees; names and amounts only, never accounts or IDs. */
    private function payroll(): array
    {
        // Totals only: no employee names or individual pay leave Najem for the model provider.
        $employees = PayrollEmployee::query()->where('user_id', $this->payrollOwner())->where('active', true)->get(['basic_fils', 'allowances_fils']);
        if ($employees->isEmpty()) {
            return ['error' => 'no employees yet; tell the person to add them on the Payroll and WPS page in the Work menu'];
        }
        $basic = (int) $employees->sum('basic_fils');
        $allowances = (int) $employees->sum('allowances_fils');

        return [
            'active_employees' => $employees->count(),
            'basic_total_aed' => $this->aed($basic),
            'allowances_total_aed' => $this->aed($allowances),
            'monthly_fixed_total_aed' => $this->aed($basic + $allowances),
            'note' => 'Before variable pay and unpaid leave, which are entered when the month\'s WPS file is made on the Payroll and WPS page in the Work menu.',
        ];
    }

    /**
     * Whose payroll this person may see, looked up once: their own as plan holder, the holder's
     * when the holder gave them the payroll task, otherwise none (PayrollAccess).
     */
    private function payrollOwner(): ?int
    {
        if ($this->payrollLoaded === false) {
            $this->payrollLoaded = true;
            $this->payrollOwnerId = app(PayrollAccess::class)->payrollOwnerId($this->userId);
        }

        return $this->payrollOwnerId;
    }

    /** The account's Foodics link, looked up once; null without a known account or a link. */
    private function foodics(): ?FoodicsConnection
    {
        if ($this->userId === null) {
            return null;
        }
        if ($this->foodicsLoaded === false) {
            $this->foodicsLoaded = true;
            $this->foodicsConnection = app(FoodicsPos::class)->connectionFor(User::query()->find($this->userId));
        }

        return $this->foodicsConnection;
    }

    /** Whether the person closes only their own branches (a branch cashier). */
    private function cashier(): bool
    {
        return $this->userId !== null
            && ($this->isCashier ??= app(DailyClosings::class)->allowedBranchIds(User::query()->find($this->userId)) !== null);
    }

    /** Whether the account has entered any daily closing; false without a known account. */
    private function closings(): bool
    {
        if ($this->userId === null) {
            return false;
        }

        return $this->hasClosings ??= app(DailyClosings::class)->hasAny(User::query()->find($this->userId));
    }

    /** Saves a day's closing figures as the person stated them. */
    private function recordClosing(array $in): array
    {
        if (! isset($in['total_with_vat'])) {
            throw new ToolInputError('total_with_vat is needed; ask the person for the day\'s sales including VAT');
        }
        $figures = ['total' => $this->fils($in, 'total_with_vat', positive: true)];
        foreach (['vat' => 'vat', 'cash' => 'cash', 'card' => 'card'] as $key => $field) {
            if (isset($in[$key])) {
                $figures[$field] = $this->fils($in, $key);
            }
        }
        foreach ($figures as $key => $fils) {
            if (! $this->wasStated($fils)) {
                throw new ToolInputError("the person did not give the $key figure; save only figures the person wrote, and ask for the missing one");
            }
        }
        if (isset($in['orders'])) {
            $orders = max(0, (int) $in['orders']);
            if (! $this->wasStated($orders * 100)) {
                throw new ToolInputError('the person did not give the number of orders; leave orders out, or ask the person for it');
            }
            $figures['orders'] = $orders;
        }
        $day = isset($in['date']) ? $this->date((string) $in['date'], 'date') : $this->today();
        $closings = app(DailyClosings::class);
        $owner = User::query()->findOrFail($this->userId);
        try {
            $branch = $closings->resolveBranch($owner, null, isset($in['branch']) ? (string) $in['branch'] : null);
        } catch (InvalidArgumentException $e) {
            throw new ToolInputError($e->getCode() === DailyClosings::BRANCH_NEEDED
                ? 'the account has several branches ('.$closings->branchesFor($owner)->pluck('name')->implode(', ').'); ask the person which branch this closing is for'
                : $e->getMessage());
        }
        if (($existing = $closings->find($owner, $day, $branch)) !== null && ! (filter_var($in['replace'] ?? false, FILTER_VALIDATE_BOOLEAN) && $this->agreed())) {
            throw new ToolInputError('this day already has a closing (total '.$this->aed($existing->total_fils).' AED'
                .($existing->orders !== null ? ', '.$existing->orders.' orders' : '').'); tell the person and ask the person whether to replace it, and call again with replace true only after they say yes');
        }
        try {
            $row = $closings->record($owner, $day, $figures, $branch);
        } catch (InvalidArgumentException $e) {
            throw new ToolInputError($e->getMessage());
        }
        $this->hasClosings = true;

        return [
            'saved' => true,
            'date' => $row->business_date->toDateString(),
            'branch' => $branch ? $closings->branchesFor($owner)->firstWhere('id', $branch)?->name : null,
            'total_aed' => $this->aed($row->total_fils),
            'sales_before_vat_aed' => $this->aed($row->net_fils),
            'vat_aed' => $this->aed($row->vat_fils),
            'orders' => $row->orders,
            'note' => isset($figures['vat']) ? 'Saved as stated.' : 'VAT was taken as 5% inside the total: say so, and that zero-rated or exempt sales would lower it.',
        ];
    }

    /** Purchases as a share of sales for a period, for the account and per branch. */
    private function foodCost(array $in): array
    {
        foreach (['from', 'to'] as $key) {
            if (blank($in[$key] ?? null)) {
                throw new ToolInputError("$key is needed; ask the person for the period");
            }
        }
        $from = $this->date((string) $in['from'], 'from');
        $to = $this->date((string) $in['to'], 'to');
        if ($to->lt($from) || $from->diffInDays($to) > 366) {
            throw new ToolInputError('the period must run forward and be at most a year; ask the person for it');
        }
        $r = app(FoodCost::class)->compute(User::query()->findOrFail($this->userId), $from, $to, $this->today());
        $notes = ['Food cost = posted purchases before VAT / sales before VAT. Suppliers the owner left out (such as rent or utilities) are not counted; they are set on the daily closing page.'];
        if ($r['percent'] === null) {
            $notes[] = 'There are no sales in the period, so no percentage: say so.';
        }
        if ($r['missing_sales_days'] > 0) {
            $notes[] = $r['missing_sales_days'].' sales day(s) are missing, which makes the percentage look higher than it is: say so.';
        }
        if ($r['unassigned_cogs_fils'] > 0) {
            $notes[] = 'Some purchases are not tied to a branch: they count in the total but in no branch; the owner can set their branch on the daily closing page.';
        }

        return [
            'from' => $r['from'],
            'to' => $r['to'],
            'sales_before_vat_aed' => $this->aed($r['sales_fils']),
            'purchases_before_vat_aed' => $this->aed($r['cogs_fils']),
            'food_cost_percent' => $r['percent'],
            'target_percent' => $r['target'],
            'over_target' => $r['over'],
            'by_branch' => array_map(fn (array $b) => [
                'branch' => $b['name'],
                'sales_before_vat_aed' => $this->aed($b['sales_fils']),
                'purchases_before_vat_aed' => $this->aed($b['cogs_fils']),
                'food_cost_percent' => $b['percent'],
                'over_target' => $b['over'],
            ], $r['branches']),
            'purchases_without_branch_aed' => $this->aed($r['unassigned_cogs_fils']),
            'left_out_suppliers_aed' => $this->aed($r['excluded_fils']),
            'note' => implode(' ', $notes),
        ];
    }

    private function sales(array $in): array
    {
        foreach (['from', 'to'] as $key) {
            if (blank($in[$key] ?? null)) {
                throw new ToolInputError("$key is needed; ask the person for the period");
            }
        }
        $from = $this->date((string) $in['from'], 'from');
        $to = $this->date((string) $in['to'], 'to');
        if ($to->lt($from)) {
            throw new ToolInputError('to is before from');
        }
        if ($from->diffInDays($to) > 366) {
            throw new ToolInputError('the period is longer than a year; ask the person for a shorter one');
        }
        if ($this->foodics() === null) {
            $sum = app(DailyClosings::class)->summary(User::query()->findOrFail($this->userId), $from, $to, $this->today());

            return [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'source' => 'daily closings entered in Najem',
                'orders' => $sum['orders'],
                'sales_before_vat_aed' => $this->aed($sum['net_fils']),
                'output_vat_aed' => $this->aed($sum['vat_fils']),
                'total_aed' => $this->aed($sum['total_fils']),
                'days_entered' => $sum['days'],
                'days_without_closing' => array_slice($sum['missing'], 0, 31),
                'by_branch' => array_map(fn (array $b) => [
                    'branch' => $b['name'],
                    'orders' => $b['orders'],
                    'sales_before_vat_aed' => $this->aed($b['net_fils']),
                    'output_vat_aed' => $this->aed($b['vat_fils']),
                    'total_aed' => $this->aed($b['total_fils']),
                    'days_without_closing' => array_slice($b['missing'], 0, 31),
                ], $sum['branches']),
                'note' => $sum['missing_days'] > 0
                    ? 'Some days have no closing entered: name them and say the totals leave them out.'
                    : 'Figures are the daily closings as entered from the till.',
            ];
        }
        $sum = app(FoodicsPos::class)->summary($this->foodics(), $from, $to, $this->today());

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'closed_orders' => $sum['orders'],
            'sales_before_vat_aed' => $this->aed($sum['net_fils']),
            'output_vat_aed' => $this->aed($sum['vat_fils']),
            'total_aed' => $this->aed($sum['total_fils']),
            'days_read' => $sum['days'],
            'missing_days' => $sum['missing_days'],
            'note' => $sum['missing_days'] > 0
                ? 'Some days are still being read from Foodics: say these figures are incomplete and to ask again in a few minutes. Closed orders by business date; returns and voids are not deducted.'
                : 'Closed Foodics orders by business date. Returns and voids are not deducted: check refunds in Foodics before filing.',
        ];
    }

    /**
     * Whether an amount appears in what the person wrote ("120,000", "120000", "١٢٠٬٠٠٠" or "120000.00").
     * Without the conversation (a direct call, a test) every amount is taken as given.
     */
    private function wasStated(int $fils): bool
    {
        if ($this->heard === null) {
            return true;
        }
        // Drop the thousands separators between digits, so "120,000" reads as 120000.
        $text = preg_replace('/(?<=\d)[,٬\s](?=\d{3}(?!\d))/u', '', $this->heard) ?? $this->heard;
        // "120 ألف" and "1.2 مليون" are amounts too.
        $text = preg_replace_callback('/(\d+(?:[.٫]\d+)?)\s*(ألف|الف|آلاف|مليون|ملايين|k|K|m|M)(?![a-zA-Z])/u', function (array $m) {
            $scale = in_array($m[2], ['مليون', 'ملايين', 'm', 'M'], true) ? 1_000_000 : 1_000;

            return $m[0].' '.number_format((float) str_replace('٫', '.', $m[1]) * $scale, 2, '.', '');
        }, $text) ?? $text;
        $whole = intdiv(abs($fils), 100);
        $cents = abs($fils) % 100;
        $number = $cents === 0
            ? $whole.'(?:[.٫]0{1,2})?'
            : $whole.'[.٫]'.sprintf('%02d', $cents).'|'.($cents % 10 === 0 ? $whole.'[.٫]'.intdiv($cents, 10) : '(?!)');

        return (bool) preg_match('/(?<![\d.٫])(?:'.$number.')(?![\d])/u', $text);
    }

    /** A UAE tax period's return is due 28 days after the period ends. */
    private const VAT_RETURN_DUE_DAYS = 28;

    /**
     * A draft VAT return: output VAT on sales less input VAT on posted purchase invoices.
     * Sales come from Foodics when the account is linked, otherwise only from figures the person gave.
     */
    private function vatReturn(array $in): array
    {
        foreach (['from', 'to'] as $key) {
            if (blank($in[$key] ?? null)) {
                throw new ToolInputError("$key is needed; ask the person for the tax period");
            }
        }
        $from = $this->date((string) $in['from'], 'from');
        $to = $this->date((string) $in['to'], 'to');
        if ($to->lt($from)) {
            throw new ToolInputError('to is before from');
        }
        if ($from->diffInDays($to) > 366) {
            throw new ToolInputError('a tax period is at most a year; ask the person for the period');
        }

        // Output side.
        $notes = [];
        $byBranch = [];
        $incomplete = false;
        if (($connection = $this->foodics()) !== null) {
            $sum = app(FoodicsPos::class)->summary($connection, $from, $to, $this->today());
            $salesNet = $sum['net_fils'];
            $outputVat = $sum['vat_fils'];
            $salesSource = 'foodics';
            $incomplete = $sum['missing_days'] > 0;
            $notes[] = 'Sales are closed Foodics orders by business date; returns and voids are not deducted, so check refunds and the VAT total in Foodics before filing.';
        } elseif ($this->closings() && ($sum = app(DailyClosings::class)->summary(User::query()->findOrFail($this->userId), $from, $to, $this->today()))['days'] > 0) {
            $salesNet = $sum['net_fils'];
            $outputVat = $sum['vat_fils'];
            $salesSource = 'daily closings entered in Najem';
            $byBranch = array_map(fn (array $b) => ['branch' => $b['name'], 'sales_before_vat_aed' => $this->aed($b['net_fils']), 'output_vat_aed' => $this->aed($b['vat_fils'])], $sum['branches']);
            if ($sum['missing_days'] > 0) {
                $incomplete = true;
                $notes[] = $sum['missing_days'].' day(s) in the period have no closing entered ('.implode(', ', array_slice($sum['missing'], 0, 10)).($sum['missing_days'] > 10 ? ', …' : '').'): say the sales leave them out.';
            }
            $notes[] = 'Sales are the daily closings as entered; check them against the till reports before filing.';
        } elseif (isset($in['sales_before_vat'])) {
            $salesNet = $this->fils($in, 'sales_before_vat', positive: true);
            if (! $this->wasStated($salesNet)) {
                throw new ToolInputError('the person did not give their sales for the period; ask the person for their sales before VAT, or to link Foodics in Settings');
            }
            // An output VAT the model worked out itself (5% of the sales) is not the person's figure: it is set aside,
            // so the answer carries the 5% assumption.
            if (isset($in['output_vat']) && ! $this->wasStated($this->fils($in, 'output_vat'))) {
                unset($in['output_vat']);
            }
            if (isset($in['output_vat'])) {
                $outputVat = $this->fils($in, 'output_vat');
            } else {
                $outputVat = intdiv($salesNet * self::VAT_RATE + 50, 100);
                $notes[] = 'Output VAT was worked out at 5% on all sales: say so, and that zero-rated or exempt sales would lower it.';
            }
            $salesSource = 'stated by the person';
        } else {
            throw new ToolInputError('the sales for the period are needed: ask the person for their sales before VAT and the output VAT, or to link Foodics in Settings');
        }

        // Input side: posted invoices dated in the period (by invoice date, or the day recorded when it has none).
        $ids = $this->limits->accountIds(User::query()->find($this->userId));
        $inPeriod = fn ($query) => $query->whereIn('user_id', $ids)->where(fn ($q) => $q
            ->where(fn ($q) => $q->whereDate('invoice_date', '>=', $from->toDateString())->whereDate('invoice_date', '<=', $to->toDateString()))
            ->orWhere(fn ($q) => $q->whereNull('invoice_date')->whereBetween('created_at', [$from->startOfDay(), $to->endOfDay()])));
        $posted = $ids === [] ? null : $inPeriod(PurchaseInvoice::query())
            ->where('status', PurchaseInvoice::STATUS_POSTED)
            ->selectRaw('COUNT(*) as count, COALESCE(SUM(subtotal),0) as subtotal, COALESCE(SUM(vat_total),0) as vat')
            ->first();
        $pending = $ids === [] ? 0 : $inPeriod(PurchaseInvoice::query())->where('status', PurchaseInvoice::STATUS_PENDING_APPROVAL)->count();
        $purchasesNet = (int) round(((float) ($posted->subtotal ?? 0)) * 100);
        $inputVat = (int) round(((float) ($posted->vat ?? 0)) * 100);
        if ($pending > 0) {
            $notes[] = "$pending purchase invoice(s) in the period await management approval and are not counted: say so.";
        }
        if ($incomplete) {
            $notes[] = $salesSource === 'foodics' ? 'Some sales days are still being read from Foodics: say the figures are incomplete and to ask again in a few minutes.' : 'The figures are incomplete: say so.';
        }
        $notes[] = 'A draft to check before filing on the FTA portal (EmaraTax); figures are not a filing.';

        $net = $outputVat - $inputVat;

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'filing_deadline' => $to->addDays(self::VAT_RETURN_DUE_DAYS)->toDateString(),
            'sales_source' => $salesSource,
            'sales_before_vat_aed' => $this->aed($salesNet),
            'output_vat_aed' => $this->aed($outputVat),
            'posted_purchase_invoices' => (int) ($posted->count ?? 0),
            'purchases_before_vat_aed' => $this->aed($purchasesNet),
            'input_vat_aed' => $this->aed($inputVat),
            $net >= 0 ? 'net_vat_payable_aed' : 'net_vat_refundable_aed' => $this->aed(abs($net)),
            'incomplete' => $incomplete,
            ...($byBranch === [] ? [] : ['sales_by_branch' => $byBranch]),
            'note' => implode(' ', $notes),
        ];
    }

    private function fils(array $in, string $key, bool $allowNegative = false, bool $positive = false): int
    {
        $value = $in[$key] ?? null;
        if ($value === null) {
            throw new ToolInputError("$key is needed; ask the person for it");
        }
        if (is_string($value)) {
            $value = str_replace([',', '٬', ' '], '', strtr($value, ['٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9', '٫' => '.']));
        }
        if (! is_numeric($value)) {
            throw new ToolInputError("$key must be a number");
        }
        $fils = (int) round(((float) $value) * 100);
        if ((! $allowNegative && $fils < 0) || abs($fils) > 1_000_000_000_000_00) {
            throw new ToolInputError("$key is out of range");
        }
        // A zero here is a figure the person never gave (a price of 0 makes a fee of 0), not a real one.
        if ($positive && $fils <= 0) {
            throw new ToolInputError("$key was not given; ask the person for the real figure instead of using 0");
        }

        return $fils;
    }

    private function date(string $value, string $key): CarbonImmutable
    {
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            throw new ToolInputError("$key must be YYYY-MM-DD");
        }

        return CarbonImmutable::createFromFormat('!Y-m-d', $value) ?: throw new ToolInputError("$key is not a date");
    }

    private function today(): CarbonImmutable
    {
        return $this->today ?? CarbonImmutable::now('Asia/Dubai')->startOfDay();
    }

    private function aed(int $fils): string
    {
        $sign = $fils < 0 ? '-' : '';
        $fils = abs($fils);

        return $sign.intdiv($fils, 100).'.'.str_pad((string) ($fils % 100), 2, '0', STR_PAD_LEFT);
    }
}
