// Acceptance checks for the browser side. backend/tests/Feature/NajemOrchestratorApiTest.php
// runs the same checks against the Laravel API.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const load = require('./load-ts.cjs');

const FRONTEND = path.join(__dirname, '..');
const BACKEND = path.join(FRONTEND, '..', 'backend');
const at = (...parts) => path.join(FRONTEND, ...parts);

const { AGENTS_CATALOG, COMPANIES, NAJEM_CATALOG } = load('lib/agents/catalog.ts');
const { buildDag, selectAgents, detectLegalContext } = load('lib/agents/semanticRouter.ts');
const { calculateInvoice, totalsFromWire, postResultFromWire } = load('lib/invoices/invoiceMath.ts');

// Values built inside the VM realm; copy them into this realm before deep comparisons.
const plain = value => JSON.parse(JSON.stringify(value));
const LEGAL_PROMPT = 'أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('catalog holds exactly 196 unique agents across the 5 companies', () => {
  assert.equal(AGENTS_CATALOG.length, 196);
  assert.equal(new Set(AGENTS_CATALOG.map(a => a.id)).size, 196);
  assert.deepEqual(plain(COMPANIES.map(c => [c.id, c.domain, c.agent_count])), [
    ['finance', 'Finance & Accounting', 52],
    ['legal', 'Legal & Compliance', 54],
    ['operations', 'Operations & Execution', 49],
    ['marketing', 'Marketing & Advertising', 20],
    ['real_estate', 'Real Estate & Property Management', 21],
  ]);
  for (const c of COMPANIES) assert.equal(AGENTS_CATALOG.filter(a => a.company === c.id).length, c.agent_count);
  for (const a of AGENTS_CATALOG) {
    assert.match(a.id, /^(FIN|LGL|OPS|MKT|RE)-\d{3}$/);
    assert.ok(a.name_ar && a.name_en && a.keywords.length, a.id);
  }
});

test('the frontend catalog is the same file the Laravel backend reads', () => {
  const backendCatalog = path.join(BACKEND, 'resources', 'data', 'najem-agent-catalog.json');
  if (!fs.existsSync(backendCatalog)) return; // frontend deployed on its own
  assert.equal(sha(at('src', 'data', 'najem-agent-catalog.json')), sha(backendCatalog));
});

test('the legal acceptance prompt routes to the organisation memory', () => {
  const dag = buildDag(LEGAL_PROMPT, NAJEM_CATALOG);
  assert.equal(dag.engine.mode, 'ollama_local');
  assert.equal(dag.engine.model, 'org-memory');
  assert.equal(dag.engine.badge_ar, 'قانوني · ذاكرة المنشأة');
  assert.ok(dag.legal_keywords.includes('دعوى'));
  assert.deepEqual(plain(dag.stages.map(s => s.key)), ['trigger', 'privacy_guard', 'agent_core', 'decision_gate', 'system_sync', 'notification']);
  assert.ok(dag.agents.length >= 1 && dag.agents.length <= 4);
  assert.equal(dag.agents[0].company, 'legal');
  assert.ok(dag.agents.some(a => a.id === 'LGL-003'));
});

test('keyword folding: ة/ه, أ/ا and diacritics do not change routing', () => {
  assert.ok(detectLegalContext('تجهيز ملف للمحكمه', NAJEM_CATALOG).length > 0);
  assert.ok(detectLegalContext('قَضَائِيّة', NAJEM_CATALOG).length > 0);
  assert.equal(detectLegalContext('حساب ضريبة القيمة المضافة', NAJEM_CATALOG).length, 0);
});

test('non-legal prompts stay on cloud unless forced; unmatched prompts get the fallback agent', () => {
  const finance = buildDag('تدقيق فاتورة مورد وحساب ضريبة القيمة المضافة', NAJEM_CATALOG);
  assert.equal(finance.engine.mode, 'cloud');
  assert.equal(finance.agents[0].company, 'finance');
  assert.equal(buildDag('تدقيق فاتورة', NAJEM_CATALOG, { forceLocal: true }).engine.reason, 'forced');
  assert.deepEqual(plain(selectAgents('zzzz', NAJEM_CATALOG).map(a => a.id)), ['OPS-047']);
  assert.equal(selectAgents(LEGAL_PROMPT, NAJEM_CATALOG, ['FIN-001'])[0].id, 'FIN-001');
});

test('45,000 AED auto-passes; adding an item to reach 55,000 escalates to WhatsApp', () => {
  const lines = [
    { description: 'Steel beams', quantity: 10, unit_price: 3000, taxable: true },
    { description: 'Site survey', quantity: 1, unit_price: 12857.14, taxable: true },
  ];
  const before = calculateInvoice(lines);
  assert.equal(before.subtotal, 42857.14);
  assert.equal(before.vat_total, 2142.86);
  assert.equal(before.grand_total, 45000);
  assert.equal(before.decision, 'AUTO_PASS');

  const after = calculateInvoice([...lines, { description: 'Crane hire', quantity: 1, unit_price: 9523.81, taxable: true }]);
  assert.equal(after.grand_total, 55000);
  assert.equal(after.decision, 'ESCALATE_WHATSAPP');
});

test('threshold is inclusive, exempt lines carry no VAT, rounding is half-up per line', () => {
  assert.equal(calculateInvoice([{ description: 'x', quantity: 1, unit_price: 50000, taxable: false }]).decision, 'AUTO_PASS');
  assert.equal(calculateInvoice([{ description: 'x', quantity: 1, unit_price: 50000.01, taxable: false }]).decision, 'ESCALATE_WHATSAPP');
  assert.equal(calculateInvoice([{ description: 'x', quantity: 1, unit_price: 0.3, taxable: true }]).vat_total, 0.02); // 1.5 fils → 2
  assert.equal(calculateInvoice([{ description: 'x', quantity: 2.5, unit_price: 0.01, taxable: true }]).subtotal, 0.03); // 2.5 fils → 3
});

test("Laravel's decimal-string amounts convert to the same numbers the browser computes", () => {
  const lines = [{ description: 'Crane hire', quantity: 2.5, unit_price: 9523.81, taxable: true }];
  const local = plain(calculateInvoice(lines));
  const wire = {
    ...local,
    lines: [{ description: 'Crane hire', quantity: '2.5', unit_price: '9523.81', taxable: true, net: '23809.53', vat: '1190.48', total: '25000.01' }],
    subtotal: '23809.53', vat_total: '1190.48', grand_total: '25000.01',
  };
  assert.deepEqual(plain(totalsFromWire(wire)), local);
  assert.equal(local.subtotal_fils + local.vat_total_fils, local.grand_total_fils);

  const posted = plain(postResultFromWire({
    reference: 'NJM-20261207-000001', status: 'posted', decision: 'AUTO_PASS', escalation_status: null, totals: wire,
    ledger_entries: [{ code: '5100', name_ar: 'مشتريات', debit: '23809.53', credit: '0.00' }, { code: '2100', name_ar: 'موردون', debit: '0.00', credit: '23809.53' }],
  }));
  assert.deepEqual(posted.ledger_entries.map(e => [e.debit, e.credit]), [[23809.53, 0], [0, 23809.53]]);
  assert.equal(posted.totals.grand_total, 25000.01);
});

test('the API client defaults to the local Laravel API and needs a URL in production', () => {
  const env = { ...process.env };
  try {
    delete process.env.NAJEM_API_BASE_URL;
    process.env.NODE_ENV = 'development';
    assert.equal(load('lib/api/client.ts').backendBaseUrl(), 'http://localhost:8000/api/v1');
    process.env.NODE_ENV = 'production';
    assert.equal(load('lib/api/client.ts').backendBaseUrl(), null);
    process.env.NAJEM_API_BASE_URL = 'https://staging.najemai.ae/api/v1/';
    assert.equal(load('lib/api/client.ts').backendBaseUrl(), 'https://staging.najemai.ae/api/v1');
  } finally {
    process.env = env;
  }
});

test('the API token stays on the server', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(at('src'))) {
    const text = fs.readFileSync(file, 'utf8');
    if (/^['"]use client['"]/.test(text)) assert.ok(!/NAJEM_ORCHESTRATOR_TOKEN|lib\/api\/client/.test(text), file);
    assert.ok(!/NEXT_PUBLIC_NAJEM/.test(text), file);
  }
});

test('the server build traces the Next.js runtime files its trace used to miss', () => {
  const includes = require(at('next.config.js')).outputFileTracingIncludes['**/*'];
  for (const file of ['next/dist/lib/framework/boundary-constants.js', 'next/dist/server/get-page-files.js', 'next/dist/pages/_error.js']) {
    assert.ok(fs.existsSync(at('node_modules', file)), file + ' exists in this Next.js version');
    const covered = includes.some(glob => {
      const g = glob.replace(/^\.\/node_modules\//, '');
      return g === file || (g.endsWith('/**/*.js') && file.startsWith(g.slice(0, -'**/*.js'.length)));
    });
    assert.ok(covered, file + ' is in outputFileTracingIncludes');
  }
});

test('the approved logo is served unchanged, and the retired artwork is gone', () => {
  // brand/dist holds the logo generated from the owner's master artwork (brand/compose.py).
  const dist = path.join(__dirname, '..', '..', 'brand', 'dist');
  const served = at('public', 'assets', 'branding', 'logo');
  for (const name of fs.readdirSync(path.join(dist, 'svg'))) {
    if (!fs.existsSync(path.join(served, name))) continue;
    assert.equal(sha(path.join(served, name)), sha(path.join(dist, 'svg', name)), name);
  }
  assert.equal(sha(at('public', 'assets', 'branding', 'najem-icon.svg')), sha(path.join(dist, 'svg', 'favicon.svg')));
  assert.ok(fs.readFileSync(at('src', 'components', 'branding', 'logoPaths.ts'), 'utf8').includes('najem-star'), 'the site draws the generated logo');
  for (const old of ['najem-logo.png', 'najem-icon.png', 'najem-mark.svg'])
    assert.equal(fs.existsSync(at('public', 'assets', 'branding', old)), false, old + ' was retired');
});

test('every scroll box contains its positioned children, so nothing widens the RTL page', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  let checked = 0;
  for (const file of walk(at('src')).filter(f => f.endsWith('.tsx'))) {
    for (const [, classes] of fs.readFileSync(file, 'utf8').matchAll(/(?:className="|cn\(')([^"']*\boverflow-(?:x-|y-)?auto\b[^"']*)/g)) {
      checked++;
      assert.match(classes, /\b(relative|absolute|fixed|sticky)\b/, path.relative(FRONTEND, file) + ': "' + classes + '"');
    }
  }
  assert.ok(checked >= 5, 'found the scroll boxes');
});

const { AUTOMATION_TEMPLATES } = load('lib/agents/templates.ts');
const { readInvoiceText, auditInvoice, invoiceKey, normalizeDigits } = load('lib/invoices/invoiceReader.ts');
const { pageLines } = load('lib/invoices/pdfLines.ts');

test('every automation template routes to the agents it promises, and every agent has one', () => {
  assert.ok(AUTOMATION_TEMPLATES.length >= 200, 'a large library');
  assert.equal(new Set(AUTOMATION_TEMPLATES.map(t => t.id)).size, AUTOMATION_TEMPLATES.length, 'unique ids');
  for (const t of AUTOMATION_TEMPLATES) {
    assert.ok(t.agents.length >= 1 && t.agents.length <= 4, t.id);
    const chosen = plain(selectAgents(t.prompt, NAJEM_CATALOG).map(a => a.id));
    for (const id of t.agents) assert.ok(chosen.includes(id), `${t.id}: ${id} not in ${chosen}`);
  }
  const covered = new Set(AUTOMATION_TEMPLATES.flatMap(t => t.agents));
  for (const agent of AGENTS_CATALOG) assert.ok(covered.has(agent.id), agent.id + ' has a template');
  assert.ok(AUTOMATION_TEMPLATES.filter(t => t.kind === 'scenario').length >= 60, 'multi-agent scenarios');
});

test('an uploaded PDF invoice is read into the form and the wrong VAT is flagged', async () => {
  const { extractTextItems, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(at('tests', 'fixtures', 'supplier-invoice.pdf'))));
  const text = (await extractTextItems(pdf)).items.map(pageLines).join('\n');
  assert.match(text, /^Steel beams 200mm 10 3,000\.00 30,000\.00 1,500\.00 31,500\.00$/m, 'table cells stay apart');

  const read = plain(readInvoiceText(text, 'supplier-invoice.pdf'));
  assert.deepEqual(read.header, {
    supplier_name: 'Gulf Construction Supplies LLC',
    supplier_trn: '100123456700003',
    invoice_number: 'INV-2026-0107',
    invoice_date: '2026-12-01',
    po_reference: 'PO-7781',
  });
  assert.deepEqual(read.lines.map(l => [l.description, l.quantity, l.unit_price, l.taxable]), [
    ['Steel beams 200mm', 10, 3000, true],
    ['Site survey', 1, 12857.14, true],
  ]);
  assert.deepEqual(read.stated, { subtotal: 42857.14, vat: 2200, total: 45057.14 });

  const { totals, notes } = auditInvoice(read.header, read.lines, { stated: read.stated, today: '2026-12-08' });
  assert.equal(totals.grand_total, 45000);
  const errors = plain(notes.filter(n => n.severity === 'error'));
  assert.deepEqual(errors.map(n => n.agent), ['FIN-002', 'FIN-002'], 'VAT and total disagree with the printout');
  assert.match(errors[0].text, /2,142\.86/);
});

test('CSV invoices and Arabic invoices with Arabic-Indic digits are read', () => {
  const csv = plain(readInvoiceText(fs.readFileSync(at('tests', 'fixtures', 'invoice-lines.csv'), 'utf8'), 'lines.csv'));
  assert.deepEqual(csv.lines.map(l => [l.quantity, l.unit_price, l.taxable]), [[10, 3000, true], [1, 12857.14, true], [1, 5000, false]]);

  assert.equal(normalizeDigits('١٠٠١٢٣٤٥٦٧٠٠٠٠٣'), '100123456700003');
  const arabic = plain(readInvoiceText([
    'مؤسسة الخليج للتوريدات الإنشائية',
    'الرقم الضريبي: ١٠٠١٢٣٤٥٦٧٠٠٠٠٣',
    'رقم الفاتورة: INV-٢٠٢٦-٠٠٤٢',
    'تاريخ الفاتورة: ٢٠٢٦/١٢/٠١',
    'جسور حديدية مقاس 200 10 3,000.00 30,000.00 1,500.00 31,500.00',
    // A right-to-left PDF row as extracted: columns mirrored, numbers first.
    '13,500.00 642.86 12,857.14 12,857.14 1 مسح هندسي للموقع',
    'المجموع قبل الضريبة 42,857.14',
    'ضريبة القيمة المضافة 5% 2,142.86',
    'الإجمالي المستحق 45,000.00',
  ].join('\n')));
  assert.equal(arabic.header.supplier_name, 'مؤسسة الخليج للتوريدات الإنشائية');
  assert.equal(arabic.header.supplier_trn, '100123456700003');
  assert.equal(arabic.header.invoice_number, 'INV-2026-0042');
  assert.equal(arabic.header.invoice_date, '2026-12-01');
  assert.deepEqual(arabic.lines.map(l => [l.description, l.quantity, l.unit_price]), [
    ['جسور حديدية مقاس 200', 10, 3000],
    ['مسح هندسي للموقع', 1, 12857.14],
  ]);
  assert.deepEqual(arabic.stated, { subtotal: 42857.14, vat: 2142.86, total: 45000 });
  const { notes } = auditInvoice(arabic.header, arabic.lines, { stated: arabic.stated, today: '2026-12-08' });
  assert.ok(notes.filter(n => n.agent === 'FIN-002').every(n => n.severity === 'ok'));
});

test('the audit agents flag missing TRN, future dates, duplicates and the 50,000 gate', () => {
  const header = { supplier_name: 'Supplier', supplier_trn: '', invoice_number: 'A-1', invoice_date: '2027-01-01', po_reference: '' };
  const lines = [{ description: 'Crane hire', quantity: 1, unit_price: 52380.96, taxable: true }];
  const seen = [invoiceKey({ ...header, supplier_trn: '100123456700003' })];
  const severity = (notes, agent) => plain(notes.filter(n => n.agent === agent).map(n => n.severity));

  const first = auditInvoice(header, lines, { today: '2026-12-08', seen }).notes;
  assert.deepEqual(severity(first, 'FIN-004'), ['error']);
  assert.deepEqual(severity(first, 'FIN-001'), ['error'], 'future date');
  assert.deepEqual(severity(first, 'FIN-007'), ['warning'], 'no PO');
  assert.deepEqual(severity(first, 'OPS-004'), ['warning'], '55,000 escalates');

  const again = auditInvoice({ ...header, supplier_trn: '100123456700003', invoice_number: ' a-1 ' }, lines, { today: '2026-12-08', seen }).notes;
  assert.deepEqual(severity(again, 'FIN-025'), ['error'], 'same supplier and number seen before');
  assert.deepEqual(severity(auditInvoice({ ...header, supplier_trn: '200123456700003' }, lines, { today: '2026-12-08' }).notes, 'FIN-004'), ['warning']);
});

const { ocrLines } = load('lib/invoices/ocrLines.ts');

test('OCR words are put back into rows, Arabic right to left', () => {
  const word = (text, x0, y0, x1 = x0 + 40 * text.length / 4, y1 = y0 + 30) => ({ text, bbox: { x0, y0, x1, y1 } });
  // Column blocks as Tesseract returns them: all labels first, then all numbers.
  const words = [
    word('الإجمالي', 1050, 752), word('المستحق', 930, 752),
    word('جسور', 1100, 452), word('حديدية', 990, 450),
    word('45,057.14', 300, 750),
    word('10', 300, 452), word('3,000.00', 420, 451), word('30,000.00', 620, 452),
    word('TAX', 60, 62), word('INVOICE', 130, 62),
  ];
  assert.equal(ocrLines(words), ['INVOICE TAX'.split(' ').reverse().join(' '), 'جسور حديدية 30,000.00 3,000.00 10', 'الإجمالي المستحق 45,057.14'].join('\n'));
});

test('a scanned Arabic invoice image is read by OCR and audited', { timeout: 120_000 }, async () => {
  require('child_process').execFileSync(process.execPath, [at('scripts', 'copy-ocr-assets.cjs')]);
  for (const file of ['worker.min.js', 'core/tesseract-core-simd-lstm.wasm.js', 'lang/ara.traineddata.gz', 'lang/eng.traineddata.gz'])
    assert.ok(fs.existsSync(at('public', 'ocr', file)), file + ' is served from this site');

  const { createWorker, OEM, PSM } = require('tesseract.js');
  const worker = await createWorker(['ara', 'eng'], OEM.LSTM_ONLY, { langPath: at('public', 'ocr', 'lang'), gzip: true, cacheMethod: 'none' });
  try {
    // Same settings as src/lib/invoices/ocr.ts.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(at('tests', 'fixtures', 'scanned-invoice.png'), {}, { blocks: true, text: true });
    const words = data.blocks.flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
    const read = plain(readInvoiceText(ocrLines(words), 'scanned-invoice.png'));

    assert.match(read.header.supplier_name, /مؤسسة الخليج للتوريدات الإنشائية/);
    assert.equal(read.header.supplier_trn, '100123456700003');
    assert.equal(read.header.invoice_number, 'INV-2026-0042');
    assert.equal(read.header.invoice_date, '2026-12-01');
    assert.deepEqual(read.lines.map(l => [l.quantity, l.unit_price]), [[10, 3000], [1, 12857.14]]);
    assert.deepEqual(read.stated, { subtotal: 42857.14, vat: 2200, total: 45057.14 });

    const { notes } = auditInvoice(read.header, read.lines, { stated: read.stated, today: '2026-12-08', ocr: true });
    assert.deepEqual(plain(notes.filter(n => n.severity === 'error').map(n => n.agent)), ['FIN-002', 'FIN-002'], 'the printed VAT is wrong');
    assert.ok(notes.some(n => n.agent === 'FIN-001' && n.severity === 'warning' && /التعرّف الضوئي/.test(n.text)), 'asks for a check against the original');
  } finally {
    await worker.terminate();
  }
});

test('the locale redirect leaves the OCR engine and other static files alone', () => {
  const source = fs.readFileSync(at('src', 'middleware.ts'), 'utf8');
  const [, pattern] = source.match(/matcher: \['([^']+)'\]/);
  const redirected = pathname => new RegExp('^' + pattern + '$').test(pathname);
  for (const p of ['/ocr/worker.min.js', '/ocr/lang/ara.traineddata.gz', '/assets/branding/najem-icon.svg', '/api/invoices/read', '/ar/workflow'])
    assert.equal(redirected(p), false, p);
  for (const p of ['/', '/workflow', '/invoices/audit', '/ocrx']) assert.equal(redirected(p), true, p);
});

const { INVOICE_STEPS, DEFAULT_STEPS, normalizeSteps, protectInvoice } = load('lib/invoices/invoiceSteps.ts');

test('optional invoice steps can be removed and added back; the gate and the posting cannot', () => {
  assert.deepEqual(plain(DEFAULT_STEPS), ['upload', 'privacy', 'audit', 'review', 'gate', 'post']);
  assert.deepEqual(plain(INVOICE_STEPS.filter(s => s.locked).map(s => s.id)), ['gate', 'post']);
  assert.deepEqual(plain(normalizeSteps([])), ['gate', 'post'], 'removing everything keeps the locked steps');
  assert.deepEqual(plain(normalizeSteps(['post', 'review', 'privacy', 'nonsense'])), ['privacy', 'review', 'gate', 'post'], 'order and validity are restored');
  assert.deepEqual(plain(normalizeSteps('garbage')), plain(DEFAULT_STEPS));
});

test('the privacy step masks Emirates IDs and IBANs in what is sent, never the TRN', () => {
  const header = { supplier_name: 'Gulf Supplies', supplier_trn: '100123456700003', invoice_number: 'INV-9', invoice_date: '2026-12-01', po_reference: 'PO-1', notes: 'حوّل إلى AE07 0331 2345 6789 0123 456' };
  const lines = [
    { description: 'أتعاب موظف هوية 784-1990-1234567-8', quantity: 1, unit_price: 100, taxable: true },
    { description: 'Steel beams', quantity: 2, unit_price: 50, taxable: true },
  ];
  const out = plain(protectInvoice(header, lines));
  assert.equal(out.header.supplier_trn, '100123456700003');
  assert.equal(out.header.notes, 'حوّل إلى AE** *** **** **** **** ***');
  assert.equal(out.lines[0].description, 'أتعاب موظف هوية 784-****-*******-8');
  assert.equal(out.lines[1].description, 'Steel beams');
  assert.deepEqual(out.masked.map(m => m.field), ['الملاحظات', 'وصف البند 1']);
  assert.equal(out.lines[0].quantity, 1);
  assert.equal(plain(protectInvoice({ ...header, notes: undefined }, [lines[1]])).masked.length, 0);
});

const { editDag, stagePolicy } = load('lib/agents/dagEdit.ts');

test('workflow stages can be removed except the locked ones; agents keep at least one', () => {
  const prompt = 'تدقيق فواتير الموردين ومطابقة أوامر الشراء';
  const dag = buildDag(prompt, NAJEM_CATALOG, {});
  assert.equal(dag.stages.length, 6);
  const policy = stagePolicy(dag, prompt);
  assert.equal(policy.decision_gate, 'money', 'invoices move money, so approval is locked');
  const edited = editDag(dag, ['notification', 'trigger', 'privacy_guard', 'decision_gate'], [], policy);
  assert.deepEqual(plain(edited.stages.map(s => s.key)), ['trigger', 'privacy_guard', 'agent_core', 'decision_gate', 'system_sync']);
  assert.deepEqual(plain(edited.stages.map(s => s.order)), [1, 2, 3, 4, 5]);
  assert.deepEqual(plain(edited.edges.at(-1)), ['decision_gate', 'system_sync']);
  assert.equal(edited.edges.length, 4);
  const ids = dag.agents.map(a => a.id);
  assert.ok(ids.length >= 2);
  assert.deepEqual(plain(editDag(dag, [], [ids[0]]).agents.map(a => a.id)), plain(ids.slice(1)));
  assert.equal(editDag(dag, [], ids).agents.length, 1, 'removing every agent keeps one');
  assert.equal(dag.stages.length, 6, 'the original is not changed');
});

const { createSessionToken, verifySessionToken, LoginLimiter, SESSION_TTL_MS, createUserToken, readUserToken } = load('lib/admin/sessionToken.ts');
const { safeNextPath, googleClaims } = load('lib/auth/nextPath.ts');

test('account sessions are signed, and only @najemai.ae accounts are administrators', () => {
  const secret = 's'.repeat(40);
  const now = 1_800_000_000_000;
  const admin = createUserToken({ id: 1, name: 'Ops', email: 'ops@najemai.ae', role: 'admin' }, secret, now);
  assert.equal(readUserToken(admin, secret, now).role, 'admin');
  assert.equal(readUserToken(admin, 't'.repeat(40), now), null, 'other secret');
  assert.equal(readUserToken(admin, secret, now + SESSION_TTL_MS + 1), null, 'expired');
  const outsider = createUserToken({ id: 2, name: 'X', email: 'x@gmail.com', role: 'admin' }, secret, now);
  assert.equal(readUserToken(outsider, secret, now).role, 'user', 'role admin without the domain is a user');
  const [v, body, sig] = admin.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), email: 'me@najemai.ae' })).toString('base64url');
  assert.equal(readUserToken(`${v}.${forged}.${sig}`, secret, now), null, 'tampering breaks the signature');
});

test('after sign-in only paths on this site are followed, and Google tokens are checked', () => {
  assert.equal(safeNextPath('/ar/workflow?x=1'), '/ar/workflow?x=1');
  for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '/\t/evil.test', '/\n/evil.test', '/x\\y', 'javascript:alert(1)', null]) assert.equal(safeNextPath(bad), '/ar/chat');
  const now = 1_800_000_000_000;
  const token = claims => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
  const good = { iss: 'https://accounts.google.com', aud: 'cid', exp: now / 1000 + 60, sub: '1', email: 'a@najemai.ae', email_verified: true, hd: 'najemai.ae' };
  assert.equal(googleClaims(token(good), 'cid', now).hd, 'najemai.ae');
  assert.equal(googleClaims(token({ ...good, aud: 'other' }), 'cid', now), null, 'wrong audience');
  assert.equal(googleClaims(token({ ...good, iss: 'https://evil.test' }), 'cid', now), null, 'wrong issuer');
  assert.equal(googleClaims(token({ ...good, exp: now / 1000 - 1 }), 'cid', now), null, 'expired');
});

test('admin session tokens are signed, expire, and need a long secret', () => {
  const secret = 'x'.repeat(40);
  const now = 1_800_000_000_000;
  const token = createSessionToken(secret, now);
  assert.equal(verifySessionToken(token, secret, now), true);
  assert.equal(verifySessionToken(token, secret, now + SESSION_TTL_MS + 1), false, 'expired');
  assert.equal(verifySessionToken(token, 'y'.repeat(40), now), false, 'other secret');
  assert.equal(verifySessionToken(token, 'short', now), false, 'short secret disables sessions');
  const [v, , nonce, sig] = token.split('.');
  assert.equal(verifySessionToken(`${v}.${now + 10 * SESSION_TTL_MS}.${nonce}.${sig}`, secret, now), false, 'expiry cannot be extended');
  assert.equal(verifySessionToken('garbage', secret, now), false);
  assert.equal(verifySessionToken(undefined, secret, now), false);
});

test('admin sign-in is locked for 15 minutes after 5 failures', () => {
  const limiter = new LoginLimiter();
  const now = 1_000;
  for (let i = 0; i < 4; i++) limiter.fail('1.2.3.4', now);
  assert.equal(limiter.blockedFor('1.2.3.4', now), 0);
  limiter.fail('1.2.3.4', now);
  assert.ok(limiter.blockedFor('1.2.3.4', now + 1000) > 0);
  assert.equal(limiter.blockedFor('5.6.7.8', now), 0, 'other clients are not affected');
  assert.equal(limiter.blockedFor('1.2.3.4', now + 15 * 60 * 1000 + 1), 0, 'the lock ends');
  limiter.succeed('1.2.3.4');
  assert.equal(limiter.blockedFor('1.2.3.4', now), 0);
});

test('every app API route checks the session first, and admin routes need an administrator', () => {
  const routes = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'route.ts' && routes.push(path.join(d, e.name))));
  for (const area of ['admin', 'settings', 'chat', 'performance', 'orchestrator', 'invoices']) {
    const dir = at('src', 'app', 'api', area);
    if (area === 'admin' || area === 'settings') assert.ok(fs.existsSync(dir), area);
    if (fs.existsSync(dir)) walk(dir);
  }
  assert.ok(routes.length >= 8);
  for (const file of routes) {
    const source = fs.readFileSync(file, 'utf8');
    const rel = path.relative(at('src', 'app', 'api'), file);
    const adminArea = /^(admin|settings|performance)[\\/]/.test(rel);
    // The orchestrator catalogue (GET) stays public; everything that does work is guarded.
    const handlers = (source.match(/export async function (GET|POST|PUT|DELETE)/g) ?? [])
      .filter(h => !(rel.startsWith('orchestrator') && h.endsWith('GET')));
    const guards = source.match(adminArea ? /await adminGuard\(req\)/g : /await (?:admin|user)Guard\(req\)/g) ?? [];
    assert.equal(guards.length, handlers.length, `${path.relative(FRONTEND, file)}: every handler is guarded`);
  }
});

const { TEMPLATE_AREAS } = load('lib/agents/templates.ts');
const { workflowStory, STAGE_TITLES } = load('lib/agents/plainWords.ts');

test('the six business areas each have their own ready automations', () => {
  const scenarios = AUTOMATION_TEMPLATES.filter(t => t.kind === 'scenario');
  for (const area of ['marketing', 'real_estate', 'legal', 'hr', 'finance', 'email']) {
    assert.ok(TEMPLATE_AREAS.includes(area), area);
    assert.ok(scenarios.filter(t => t.area === area).length >= 6, `${area} has at least 6 scenarios`);
  }
  assert.ok(AUTOMATION_TEMPLATES.every(t => TEMPLATE_AREAS.includes(t.area)), 'every template has a known area');
  for (const company of ['marketing', 'real_estate']) {
    assert.ok(scenarios.some(t => t.agents.some(id => AGENTS_CATALOG.find(a => a.id === id).company === company)), company);
  }
});

test('a workflow reads as plain sentences with its own numbers and choices', () => {
  const dag = buildDag('فحص المستأجر ثم تسجيل عقد الإيجار في إيجاري واستلام شيكات الإيجار', NAJEM_CATALOG, { thresholdAed: 20000 });
  const story = plain(workflowStory(dag, { trigger: 'monthly', notify: 'both' }));
  assert.equal(story.length, 6);
  assert.equal(story[0], 'يبدأ أول كل شهر.');
  assert.match(story[2], /مسجل عقود الإيجار في إيجاري/);
  assert.match(story[3], /20,000 درهم/);
  assert.equal(story[5], 'تصلك النتيجة على واتساب والبريد.');
  assert.equal(STAGE_TITLES.decision_gate, 'موافقتك');
});

const { parseSlides } = load('lib/chat/slides.ts');

test('a slide deck answer is split into slides with points and speaker notes', () => {
  const deck = parseSlides([
    '## الشريحة 1: المقدمة',
    '- من نحن',
    '- ماذا نقدم',
    'ملاحظات المتحدث: رحّب بالحضور.',
    '## الشريحة 2: **الخطة**',
    '1. الربع الأول',
  ].join('\n'));
  assert.deepEqual(plain(deck), [
    { title: 'المقدمة', points: ['من نحن', 'ماذا نقدم'], notes: 'رحّب بالحضور.' },
    { title: 'الخطة', points: ['الربع الأول'], notes: '' },
  ]);
  assert.deepEqual(plain(parseSlides('إجابة عادية\n- نقطة')), []);
});

test('approval is locked only for automations that act; reports like Nafis can drop it', () => {
  const policyOf = id => {
    const t = AUTOMATION_TEMPLATES.find(x => x.id === id);
    return stagePolicy(buildDag(t.prompt, NAJEM_CATALOG, {}), t.prompt);
  };
  const nafis = policyOf('hr-emiratisation');
  assert.equal(nafis.decision_gate, undefined, 'Emiratisation report needs no approval');
  assert.equal(nafis.privacy_guard, 'privacy');
  assert.equal(policyOf('ops-new-hire').decision_gate, 'people');
  const gated = AUTOMATION_TEMPLATES.filter(t => stagePolicy(buildDag(t.prompt, NAJEM_CATALOG, {}), t.prompt).decision_gate);
  assert.ok(gated.length > 0 && gated.length < AUTOMATION_TEMPLATES.length, 'some automations lock approval, some do not');
  const legal = buildDag('رفع دعوى أمام المحكمة', NAJEM_CATALOG, {});
  assert.equal(stagePolicy(legal, 'رفع دعوى أمام المحكمة').decision_gate, 'legal');
});

test('every agent holds skills from the 2026 skills library, with the core skill on top', () => {
  const ids = new Set(NAJEM_CATALOG.skills.map(s => s.id));
  assert.ok(ids.has(NAJEM_CATALOG.routing.core_skill));
  assert.ok(NAJEM_CATALOG.skills.length >= 25);
  for (const skill of NAJEM_CATALOG.skills) assert.ok(skill.name_ar && skill.name_en && skill.guide_ar.length > 40, skill.id);
  for (const a of AGENTS_CATALOG) {
    assert.ok(a.skills.length >= 1, a.id);
    for (const id of a.skills) assert.ok(ids.has(id), `${a.id}: ${id}`);
  }
  // Every skill is used by at least one agent (the core skill by all).
  const used = new Set(AGENTS_CATALOG.flatMap(a => a.skills));
  for (const id of ids) if (id !== NAJEM_CATALOG.routing.core_skill) assert.ok(used.has(id), id);
});


test('skills audit 2026-12-10: every agent has a second skill and the UAE specifics are covered', () => {
  const byId = new Map(NAJEM_CATALOG.skills.map(s => [s.id, s]));
  assert.ok(NAJEM_CATALOG.skills.length >= 47);
  for (const a of AGENTS_CATALOG) assert.ok(a.skills.length >= 2, `${a.id} has only ${a.skills.join(',')}`);
  // UAE topics the agents are sold for, each inside a skill guide.
  const guides = NAJEM_CATALOG.skills.map(s => s.guide_ar).join(' ');
  for (const topic of ['WPS', 'نافس', 'إيجاري', 'ريرا', 'تصريح المعلن', 'المرسوم بقانون اتحادي رقم 45 لسنة 2021', 'Trakheesi', 'توثيق', 'ICV', 'فيديك', 'goAML', 'Peppol'])
    assert.ok(guides.includes(topic), topic);
  const has = (agent, skill) => assert.ok(AGENTS_CATALOG.find(a => a.id === agent).skills.includes(skill), `${agent} → ${skill}`);
  for (const [agent, skill] of [['OPS-019', 'visa-pro-ics'], ['OPS-020', 'emiratisation-nafis'], ['FIN-013', 'emiratisation-nafis'],
    ['LGL-024', 'company-licensing'], ['LGL-033', 'ip-trademarks'], ['LGL-037', 'construction-fidic'], ['LGL-018', 'restructuring-insolvency'],
    ['LGL-040', 'tenders-icv'], ['OPS-036', 'tenders-icv'], ['RE-011', 'real-estate-marketing'], ['RE-001', 'tenancy-other-emirates'],
    ['MKT-015', 'reviews-reputation'], ['OPS-034', 'esg-hse'], ['RE-019', 'insurance-claims'], ['OPS-002', 'document-intelligence']])
    { assert.ok(byId.has(skill), skill); has(agent, skill); }
  // Every template's agents come with their full skill set (two or more each).
  for (const t of AUTOMATION_TEMPLATES) for (const id of t.agents) {
    const a = AGENTS_CATALOG.find(x => x.id === id);
    assert.ok(a && a.skills.length >= 2, `${t.id}: ${id}`);
  }
});

test('skills library holds more than 189 distinct skills, each held by an agent', () => {
  const skills = NAJEM_CATALOG.skills;
  assert.ok(skills.length > 189, `only ${skills.length} skills`);
  for (const key of ['id', 'name_ar', 'name_en', 'guide_ar']) {
    const seen = new Set();
    for (const s of skills) { assert.ok(!seen.has(s[key]), `duplicate ${key}: ${s[key]}`); seen.add(s[key]); }
  }
  for (const s of skills) assert.ok(/^[a-z0-9-]+$/.test(s.id) && s.guide_ar.length >= 120, s.id);
  const used = new Set(AGENTS_CATALOG.flatMap(a => a.skills));
  for (const s of skills) if (s.id !== NAJEM_CATALOG.routing.core_skill) assert.ok(used.has(s.id), `${s.id} held by no agent`);
  // Every company draws on its own specialist skills.
  const byCompany = {};
  for (const a of AGENTS_CATALOG) for (const s of a.skills) (byCompany[a.company] ??= new Set()).add(s);
  for (const [company, set] of Object.entries(byCompany)) assert.ok(set.size >= 25, `${company}: ${set.size}`);
  const has = (agent, skill) => assert.ok(AGENTS_CATALOG.find(a => a.id === agent).skills.includes(skill), `${agent} → ${skill}`);
  has('FIN-013', 'wps-sif-file'); has('OPS-024', 'email-sorting'); has('RE-002', 'rent-index-increase');
  has('MKT-007', 'influencer-agreements'); has('LGL-014', 'mohre-labour-complaint'); has('RE-001', 'ejari-registration');
});
test('marketing and real estate agents can be pinned through the BFF, with the wizard choices', () => {
  const route = fs.readFileSync(at('src', 'app', 'api', 'orchestrator', 'route.ts'), 'utf8');
  assert.match(route, /\(FIN\|LGL\|OPS\|MKT\|RE\)/);
  assert.match(route, /trigger: z\.enum\(\['message', 'upload', 'daily', 'weekly', 'monthly'\]\)/);
  const php = path.join(BACKEND, 'app', 'Http', 'Controllers', 'Api', 'V1', 'OrchestratorController.php');
  if (fs.existsSync(php)) assert.match(fs.readFileSync(php, 'utf8'), /\(FIN\|LGL\|OPS\|MKT\|RE\)/);
});

test('saved workflows can be run, listed and called by webhook through the BFF', () => {
  for (const file of [['workflows', '[id]', 'run'], ['workflows', '[id]', 'runs'], ['hooks', 'workflows', '[token]']]) {
    assert.ok(fs.existsSync(at('src', 'app', 'api', ...file, 'route.ts')), file.join('/'));
  }
  const hook = fs.readFileSync(at('src', 'app', 'api', 'hooks', 'workflows', '[token]', 'route.ts'), 'utf8');
  assert.match(hook, /\[A-Za-z0-9\]\{48\}/);
  assert.doesNotMatch(hook, /userGuard/); // public: the token is the credential
});

test('model answers never show Markdown marks: tables, quotes, rules, links and italics', () => {
  const { parseBlocks, plain, cleanInline } = load('lib/chat/blocks.ts');
  const answer = [
    '## الإجازة السنوية',
    '> ملاحظة: الإجابة إرشادية',
    '| مدة الخدمة | الاستحقاق |',
    '|---|:---:|',
    '| أكثر من 6 أشهر | يومان عن كل شهر |',
    '| سنة فأكثر | **30 يومًا** |',
    '---',
    'راجع [قانون العمل](https://example.ae/law) و*اللائحة* و__المادة 29__.',
  ].join('\n');
  const blocks = JSON.parse(JSON.stringify(parseBlocks(answer)));
  assert.deepEqual(blocks.map(b => b.kind), ['heading', 'paragraph', 'table', 'paragraph']);
  const table = blocks[2];
  assert.deepEqual(table.header.map(c => plain(c.map(r => r.text).join(''))), ['مدة الخدمة', 'الاستحقاق']);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[1][1], [{ text: '30 يومًا', bold: true }]);
  const text = blocks.flatMap(b => b.runs ?? []).map(r => r.text).join(' ');
  assert.doesNotMatch(text, /[|>#\]\[]|\*|__|https?:/);
  assert.match(text, /قانون العمل/);
  assert.equal(cleanInline('**غامق** و*مائل*'), '**غامق** ومائل');
});

test('a PDF memory file gives its text, and a scanned or fake one gives none', async () => {
  const { pdfMemoryText } = load('lib/pdfText.ts', { moduleMocks: { unpdf: await import('unpdf') }, Uint8Array, String });
  const file = name => new File([fs.readFileSync(at('tests', 'fixtures', name))], name);
  const text = await pdfMemoryText(file('supplier-invoice.pdf'));
  assert.ok(text && text.length > 100);
  assert.equal(await pdfMemoryText(file('scanned-invoice.pdf')), null);
  assert.equal(await pdfMemoryText(new File(['not a pdf at all, only text'], 'notes.pdf')), null);
});

test('the MCP server answers initialize, lists tools and calls them as the key owner', async () => {
  const KEY = 'nj_' + 'A'.repeat(40);
  const calls = [];
  const backendRequest = async (pathName, init = {}) => {
    calls.push({ pathName, body: init.body });
    if (pathName === 'connect/resolve') return init.body.key === KEY ? { ok: true, status: 200, data: { user_id: 7, admin: false, name: 'سارة' } } : { ok: false, status: 401, message: 'مفتاح نجم غير صحيح أو أُلغي.', reachable: true };
    if (pathName.startsWith('workflows?')) return { ok: true, status: 200, data: { total: 1, data: [{ id: 3, name: 'فواتير', status: 'live', trigger: 'upload', notify: 'email', active: true, next_run_at: null, last_run_at: null, agents: [{ id: 'FIN-001', name_ar: 'مدقق', name_en: 'Auditor' }] }] } };
    if (pathName === 'chat') return { ok: true, status: 200, data: { answer: 'النسبة 5%.', agents: [{ name: 'حاسب الضريبة' }], sources: [], legal_context: false } };
    return { ok: false, status: 404, message: 'x', reachable: true };
  };
  const { serveMcp, TOOLS } = load('lib/mcp/server.ts', { moduleMocks: { '@/lib/api/client': { backendRequest } }, Request, Headers });
  const post = (body, key = KEY) => serveMcp(new Request('https://najemai.ae/api/mcp', { method: 'POST', body: JSON.stringify(body) }), key);

  const init = await (await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })).json();
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'najem');
  assert.ok(init.result.capabilities.tools);
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

  const listed = await (await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  assert.deepEqual(listed.result.tools.map(tool => tool.name), plain(TOOLS.map(tool => tool.name)));
  for (const tool of listed.result.tools) assert.equal(tool.inputSchema.type, 'object');

  const asked = await (await post({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'najem_ask', arguments: { question: 'ما نسبة الضريبة؟' } } })).json();
  assert.equal(asked.result.content[0].text, 'النسبة 5%.');
  assert.equal(calls.find(c => c.pathName === 'chat').body.user_id, 7);

  const flows = await (await post({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'najem_list_workflows', arguments: {} } })).json();
  assert.equal(flows.result.structuredContent.workflows[0].name, 'فواتير');
  assert.ok(calls.some(c => c.pathName === 'workflows?user_id=7'));

  const bad = await (await post({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'najem_run_workflow', arguments: { workflow_id: -1 } } })).json();
  assert.equal(bad.result.isError, true);
  assert.equal((await (await post({ jsonrpc: '2.0', id: 6, method: 'nope' })).json()).error.code, -32601);

  const denied = await post({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, 'nj_' + 'B'.repeat(40));
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('www-authenticate'), /Bearer/);
  assert.equal((await post({ jsonrpc: '2.0', id: 8, method: 'tools/list' }, null)).status, 401);
});

test('the public API is described by an OpenAPI file with a bearer key', () => {
  const { openApi } = load('lib/connect/openapi.ts');
  const spec = plain(openApi('https://najemai.ae'));
  assert.equal(spec.servers[0].url, 'https://najemai.ae/api/public/v1');
  assert.equal(spec.components.securitySchemes.najemKey.scheme, 'bearer');
  assert.deepEqual(Object.keys(spec.paths).sort(), ['/agents', '/approvals', '/approvals/{id}/approve', '/approvals/{id}/reject', '/ask', '/me', '/workflows', '/workflows/{id}/run', '/workflows/{id}/runs']);
  const ids = Object.values(spec.paths).flatMap(item => Object.values(item).map(op => op.operationId));
  assert.equal(new Set(ids).size, ids.length);
});

test('browser masking hides cards, UAE mobiles and emails like the server, and keeps TRNs', () => {
  const { maskSensitive } = load('lib/privacy/mask.ts');
  assert.equal(maskSensitive('Card 4111 1111 1111 1111 ok'), 'Card **** **** **** 1111 ok');
  assert.equal(maskSensitive('Ref 4111 1111 1111 1112'), 'Ref 4111 1111 1111 1112'); // fails the Luhn check
  assert.equal(maskSensitive('Phone 0501234567'), 'Phone +971 5* *** **67');
  assert.equal(maskSensitive('Mobile +971 55 123 4589'), 'Mobile +971 5* *** **89');
  assert.equal(maskSensitive('Office 0401234567'), 'Office 0401234567');
  assert.equal(maskSensitive('Mail ahmed.ali@example.ae now'), 'Mail a***@example.ae now');
  assert.equal(maskSensitive('TRN 100123456700003'), 'TRN 100123456700003');
  assert.equal(maskSensitive('ID 784-1985-7654321-3'), 'ID 784-****-*******-3');
  assert.equal(maskSensitive('IBAN AE070331234567890123456'), 'IBAN AE** *** **** **** **** ***');
});

test('the public API and MCP ask accept a sensitive flag', () => {
  const server = fs.readFileSync(at('src', 'lib', 'mcp', 'server.ts'), 'utf8');
  const core = fs.readFileSync(at('src', 'lib', 'connect', 'core.ts'), 'utf8');
  assert.match(server, /private: \{ type: 'boolean'/);
  assert.match(core, /private: sensitive/);
});

test('a Najem key is read as «Bearer nj_…», as a bare token (the xAI API) or from X-Najem-Key', () => {
  const { keyFrom } = load('lib/connect/core.ts', { moduleMocks: { '@/lib/api/client': { backendRequest: async () => ({ ok: false }) } }, Headers });
  const key = 'nj_' + 'a'.repeat(40);
  assert.equal(keyFrom(new Headers({ authorization: `Bearer ${key}` })), key);
  assert.equal(keyFrom(new Headers({ authorization: key })), key);
  assert.equal(keyFrom(new Headers({ 'x-najem-key': key })), key);
  assert.equal(keyFrom(new Headers({ authorization: 'Basic abc' })), null);
  assert.equal(keyFrom(new Headers({ authorization: 'nj_short' })), null);
});

test('MCP approval tools follow the key scopes, send the key id and need an idempotency key', async () => {
  const APPROVER = 'nj_' + 'C'.repeat(40);
  const READER = 'nj_' + 'D'.repeat(40);
  const calls = [];
  const backendRequest = async (pathName, init = {}) => {
    calls.push({ pathName, body: init.body });
    if (pathName === 'connect/resolve') {
      if (init.body.key === APPROVER) return { ok: true, status: 200, data: { user_id: 7, admin: false, name: 'عيسى', key_id: 31, scopes: ['workflows:read', 'workflows:run', 'approvals:read', 'approvals:write'] } };
      if (init.body.key === READER) return { ok: true, status: 200, data: { user_id: 7, admin: false, name: 'عيسى', key_id: 32, scopes: ['workflows:read', 'approvals:read'] } };
      return { ok: false, status: 401, message: 'x', reachable: true };
    }
    if (pathName.startsWith('approvals?')) return { ok: true, status: 200, data: { approvals: [{ approval_id: 9, amount_aed: 1050, status: 'pending' }], next_cursor: null } };
    if (pathName === 'approvals/9/approve') return { ok: true, status: 200, data: { approval: { approval_id: 9, status: 'approved' }, replayed: false } };
    return { ok: false, status: 404, message: 'x', reachable: true };
  };
  const { serveMcp, TOOLS } = load('lib/mcp/server.ts', { moduleMocks: { '@/lib/api/client': { backendRequest } }, Request, Headers });
  const call = async (key, name, args) => (await (await serveMcp(new Request('https://najemai.ae/api/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), key)).json()).result;

  const names = TOOLS.map(tool => tool.name);
  for (const name of ['najem_list_pending_approvals', 'najem_approve_run', 'najem_reject_run']) assert.ok(names.includes(name));

  const listed = await call(READER, 'najem_list_pending_approvals', { limit: 5 });
  assert.equal(listed.structuredContent.approvals[0].amount_aed, 1050);
  assert.ok(calls.some(c => c.pathName === 'approvals?user_id=7&key_id=32&limit=5'));

  const refused = await call(READER, 'najem_approve_run', { approval_id: 9, idempotency_key: 'approve-0001' });
  assert.equal(refused.isError, true);
  assert.ok(!calls.some(c => c.pathName === 'approvals/9/approve'));
  assert.equal((await call(READER, 'najem_run_workflow', { workflow_id: 3 })).isError, true);
  assert.ok(!calls.some(c => c.pathName === 'workflows/3/run'));

  assert.equal((await call(APPROVER, 'najem_approve_run', { approval_id: 9 })).isError, true);
  assert.equal((await call(APPROVER, 'najem_approve_run', { approval_id: 9, idempotency_key: 'short' })).isError, true);
  const approved = await call(APPROVER, 'najem_approve_run', { approval_id: 9, idempotency_key: 'approve-0001', note: 'تمام' });
  assert.equal(approved.structuredContent.approval.status, 'approved');
  const sent = calls.find(c => c.pathName === 'approvals/9/approve').body;
  assert.equal(sent.key_id, 31);
  assert.equal(sent.user_id, 7);
  assert.equal(sent.idempotency_key, 'approve-0001');
  assert.equal(sent.note, 'تمام');
});

test('payroll is shown only to the plan holder and members given the payroll task', () => {
  const read = (...parts) => fs.readFileSync(at('src', ...parts), 'utf8');
  const sidebar = read('components', 'site', 'AppSidebar.tsx');
  assert.match(sidebar, /href: '\/payroll'[^\n]*payroll: true/, 'the payroll menu item is gated');
  assert.match(sidebar, /!item\.payroll \|\| payroll/, 'a gated item needs the payroll flag');
  assert.match(read('app', '[locale]', '(app)', 'layout.tsx'), /payroll=\{await payrollAllowed\(user\)\}/, 'the layout asks the backend');
  assert.match(read('app', '[locale]', '(app)', 'payroll', 'page.tsx'), /payrollAllowed\(user\)/, 'the page refuses without access');
  const access = read('lib', 'payroll', 'access.ts');
  assert.match(access, /account\/payroll\/access/);
  assert.match(access, /result\.ok && result\.data\?\.allowed === true/, 'anything but a clear yes hides payroll');
  const grant = read('app', 'api', 'account', 'team', '[id]', 'route.ts');
  assert.match(grant, /export async function PUT/);
  assert.match(grant, /typeof body\.payroll !== 'boolean'/);
  assert.match(read('components', 'account', 'TeamMembers.tsx'), /role="switch"[\s\S]*payroll: on/, 'the holder toggles the task per user');
});

test('a Z report photo fills the daily closing form: totals, VAT, orders, cash and cards', () => {
  const { readZReport } = load('lib/closings/zReport.ts');
  const english = plain(readZReport([
    'LALOCA CAFE', 'Z REPORT', 'Date: 11/12/2026 23:41', 'Gross Sales 4,520.00', 'Discounts 120.00',
    'Net Sales (excl. VAT) 4,190.48', 'VAT 5% 209.52', 'Total incl. VAT 4,400.00', 'Refunds 35.00',
    'No. of Orders 132', 'Cash 1,250.00', 'Visa 2,100.00', 'Mastercard 1,050.00', 'Opening float 500.00',
  ].join('\n')));
  assert.deepEqual(english, {
    found: ['total', 'net', 'vat', 'orders', 'cash', 'card'], warnings: [], date: '2026-12-11',
    total: 4400, net: 4190.48, vat: 209.52, orders: 132, cash: 1250, card: 3150,
  });

  // Arabic, with Arabic-Indic digits and separators.
  const arabic = plain(readZReport('تقرير نهاية اليوم\nالتاريخ ٢٠٢٦/١٢/١١\nصافي المبيعات ٣٬٨٠٠٫٠٠\nضريبة القيمة المضافة ١٩٠٫٠٠\nالإجمالي شامل الضريبة ٣٬٩٩٠٫٠٠\nعدد الطلبات ٩٨\nنقداً ١٬٠٠٠٫٠٠\nالبطاقات ٢٬٩٩٠٫٠٠'));
  assert.equal(arabic.total, 3990);
  assert.equal(arabic.vat, 190);
  assert.equal(arabic.orders, 98);
  assert.equal(arabic.card, 2990);

  // "Tax 47.50" is VAT, not a multiplier; the total is net plus VAT when none is printed.
  const short = plain(readZReport('Sub Total 950.00\nTax 47.50\nTransactions 31'));
  assert.deepEqual([short.total, short.net, short.vat, short.orders], [997.5, 950, 47.5, 31]);

  // Only the amount before VAT: 5% is added and the person is told.
  const netOnly = plain(readZReport('Net Sales 1,000.00'));
  assert.equal(netOnly.total, 1050);
  assert.equal(netOnly.warnings.length, 1);

  // Figures that do not add up are flagged, and a report with no sales total yields none.
  assert.equal(plain(readZReport('Net Sales 1,000.00\nVAT 50.00\nTotal incl VAT 1,100.00')).warnings.length, 1);
  assert.equal(plain(readZReport('Refunds 20.00\nDiscount 15.00\nOpening float 500')).total, undefined);
});
