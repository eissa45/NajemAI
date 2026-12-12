<?php

/*
 * Official UAE government sources Najem Bot reads and cites. Only these domains (and their
 * subdomains) may be fetched by the uae_gov_source tool. Collected on 2026-12-12 from the UAE
 * Cabinet's list of ministries and federal authorities (uaecabinet.ae/en/ministries-and-federal-authorities),
 * u.ae's page on the local governments of the seven emirates, and each entity's own site.
 *
 * Each entry: domain, Arabic and English name, scope (federal or the emirate), and topic words
 * (Arabic and English) that route a question to it. Add an entity here, never a non-government site.
 */
return [
    // Federal portals and legislation.
    ['domain' => 'u.ae', 'ar' => 'البوابة الرسمية لحكومة الإمارات', 'en' => 'The Official Portal of the UAE Government', 'scope' => 'federal', 'topics' => ['خدمات', 'حكومة', 'إقامة', 'تأشيرة', 'عمل', 'تعليم', 'صحة', 'service', 'government', 'visa', 'residency']],
    ['domain' => 'uaelegislation.gov.ae', 'ar' => 'منصة التشريعات الاتحادية', 'en' => 'UAE Federal Legislation', 'scope' => 'federal', 'topics' => ['قانون', 'مرسوم', 'تشريع', 'لائحة', 'قرار وزاري', 'مادة', 'law', 'decree', 'legislation', 'regulation', 'article']],
    ['domain' => 'uaecabinet.ae', 'ar' => 'مجلس الوزراء', 'en' => 'UAE Cabinet', 'scope' => 'federal', 'topics' => ['مجلس الوزراء', 'قرار مجلس الوزراء', 'cabinet', 'cabinet resolution']],
    ['domain' => 'wam.ae', 'ar' => 'وكالة أنباء الإمارات', 'en' => 'Emirates News Agency (WAM)', 'scope' => 'federal', 'topics' => ['خبر', 'إعلان', 'news', 'announcement']],

    // Ministries.
    ['domain' => 'moj.gov.ae', 'ar' => 'وزارة العدل', 'en' => 'Ministry of Justice', 'scope' => 'federal', 'topics' => ['محكمة', 'قضاء', 'كاتب العدل', 'توثيق', 'court', 'justice', 'notary']],
    ['domain' => 'mohre.gov.ae', 'ar' => 'وزارة الموارد البشرية والتوطين', 'en' => 'Ministry of Human Resources and Emiratisation', 'scope' => 'federal', 'topics' => ['عمل', 'عامل', 'عقد عمل', 'مكافأة نهاية الخدمة', 'توطين', 'إجازة', 'أجور', 'labour', 'employment', 'gratuity', 'emiratisation', 'wps']],
    ['domain' => 'mof.gov.ae', 'ar' => 'وزارة المالية', 'en' => 'Ministry of Finance', 'scope' => 'federal', 'topics' => ['ميزانية', 'مالية', 'ضريبة الشركات', 'اتفاقية ضريبية', 'budget', 'finance', 'corporate tax', 'tax treaty']],
    ['domain' => 'moet.gov.ae', 'ar' => 'وزارة الاقتصاد والسياحة', 'en' => 'Ministry of Economy and Tourism', 'scope' => 'federal', 'topics' => ['رخصة تجارية', 'شركة', 'اقتصاد', 'سياحة', 'علامة تجارية', 'trade licence', 'company', 'economy', 'trademark', 'tourism']],
    ['domain' => 'moi.gov.ae', 'ar' => 'وزارة الداخلية', 'en' => 'Ministry of Interior', 'scope' => 'federal', 'topics' => ['شرطة', 'مرور', 'مخالفة', 'police', 'traffic', 'fine']],
    ['domain' => 'mofa.gov.ae', 'ar' => 'وزارة الخارجية', 'en' => 'Ministry of Foreign Affairs', 'scope' => 'federal', 'topics' => ['تصديق', 'سفارة', 'سفر', 'attestation', 'embassy', 'travel']],
    ['domain' => 'mohap.gov.ae', 'ar' => 'وزارة الصحة ووقاية المجتمع', 'en' => 'Ministry of Health and Prevention', 'scope' => 'federal', 'topics' => ['صحة', 'ترخيص طبي', 'دواء', 'health', 'medical licence', 'medicine']],
    ['domain' => 'moe.gov.ae', 'ar' => 'وزارة التربية والتعليم', 'en' => 'Ministry of Education', 'scope' => 'federal', 'topics' => ['مدرسة', 'تعليم', 'معادلة شهادة', 'school', 'education', 'equivalency']],
    ['domain' => 'moei.gov.ae', 'ar' => 'وزارة الطاقة والبنية التحتية', 'en' => 'Ministry of Energy and Infrastructure', 'scope' => 'federal', 'topics' => ['طاقة', 'إسكان', 'بنية تحتية', 'energy', 'housing', 'infrastructure']],
    ['domain' => 'moiat.gov.ae', 'ar' => 'وزارة الصناعة والتكنولوجيا المتقدمة', 'en' => 'Ministry of Industry and Advanced Technology', 'scope' => 'federal', 'topics' => ['صناعة', 'مصنع', 'مواصفات', 'industry', 'factory', 'standards']],
    ['domain' => 'trade.gov.ae', 'ar' => 'وزارة التجارة الخارجية', 'en' => 'Ministry of Foreign Trade', 'scope' => 'federal', 'topics' => ['تجارة خارجية', 'تصدير', 'استيراد', 'foreign trade', 'export', 'import']],
    ['domain' => 'moccae.gov.ae', 'ar' => 'وزارة التغير المناخي والبيئة', 'en' => 'Ministry of Climate Change and Environment', 'scope' => 'federal', 'topics' => ['بيئة', 'زراعة', 'climate', 'environment', 'agriculture']],
    ['domain' => 'mocd.gov.ae', 'ar' => 'وزارة تمكين المجتمع', 'en' => 'Ministry of Community Empowerment', 'scope' => 'federal', 'topics' => ['دعم اجتماعي', 'أصحاب الهمم', 'social support', 'people of determination']],
    ['domain' => 'moca.gov.ae', 'ar' => 'وزارة الثقافة', 'en' => 'Ministry of Culture', 'scope' => 'federal', 'topics' => ['ثقافة', 'نشر', 'culture', 'publishing']],
    ['domain' => 'mcy.gov.ae', 'ar' => 'وزارة الرياضة', 'en' => 'Ministry of Sports', 'scope' => 'federal', 'topics' => ['رياضة', 'sports']],
    ['domain' => 'mod.gov.ae', 'ar' => 'وزارة الدفاع', 'en' => 'Ministry of Defence', 'scope' => 'federal', 'topics' => ['دفاع', 'defence']],
    ['domain' => 'mfnca.gov.ae', 'ar' => 'وزارة الدولة لشؤون المجلس الوطني الاتحادي', 'en' => 'Ministry of State for Federal National Council Affairs', 'scope' => 'federal', 'topics' => ['المجلس الوطني', 'fnc']],
    ['domain' => 'alusra.gov.ae', 'ar' => 'وزارة الأسرة', 'en' => 'Ministry of Family', 'scope' => 'federal', 'topics' => ['أسرة', 'family']],

    // Federal authorities.
    ['domain' => 'tax.gov.ae', 'ar' => 'الهيئة الاتحادية للضرائب', 'en' => 'Federal Tax Authority', 'scope' => 'federal', 'topics' => ['ضريبة', 'ضريبة القيمة المضافة', 'رقم ضريبي', 'ضريبة انتقائية', 'ضريبة الشركات', 'vat', 'tax', 'trn', 'excise', 'corporate tax', 'e-invoicing', 'فوترة إلكترونية']],
    ['domain' => 'icp.gov.ae', 'ar' => 'الهيئة الاتحادية للهوية والجنسية والجمارك وأمن المنافذ', 'en' => 'Federal Authority for Identity, Citizenship, Customs and Port Security', 'scope' => 'federal', 'topics' => ['هوية', 'إقامة', 'تأشيرة', 'جنسية', 'جمارك', 'emirates id', 'residency', 'visa', 'customs']],
    ['domain' => 'centralbank.ae', 'ar' => 'مصرف الإمارات العربية المتحدة المركزي', 'en' => 'Central Bank of the UAE', 'scope' => 'federal', 'topics' => ['بنك', 'مصرف', 'تمويل', 'سعر صرف', 'غسل الأموال', 'bank', 'finance', 'exchange rate', 'aml']],
    ['domain' => 'sca.gov.ae', 'ar' => 'هيئة الأوراق المالية والسلع', 'en' => 'Securities and Commodities Authority', 'scope' => 'federal', 'topics' => ['أسهم', 'أوراق مالية', 'استثمار', 'securities', 'shares', 'investment fund']],
    ['domain' => 'gpssa.gov.ae', 'ar' => 'الهيئة العامة للمعاشات والتأمينات الاجتماعية', 'en' => 'General Pension and Social Security Authority', 'scope' => 'federal', 'topics' => ['معاش', 'تقاعد', 'تأمينات اجتماعية', 'pension', 'social security']],
    ['domain' => 'tdra.gov.ae', 'ar' => 'هيئة تنظيم الاتصالات والحكومة الرقمية', 'en' => 'Telecommunications and Digital Government Regulatory Authority', 'scope' => 'federal', 'topics' => ['اتصالات', 'رقمي', 'telecom', 'digital']],
    ['domain' => 'fahr.gov.ae', 'ar' => 'الهيئة الاتحادية للموارد البشرية الحكومية', 'en' => 'Federal Authority for Government Human Resources', 'scope' => 'federal', 'topics' => ['موظف حكومي', 'موارد بشرية حكومية', 'government employee']],
    ['domain' => 'gcaa.gov.ae', 'ar' => 'الهيئة العامة للطيران المدني', 'en' => 'General Civil Aviation Authority', 'scope' => 'federal', 'topics' => ['طيران', 'طائرة مسيرة', 'aviation', 'drone']],
    ['domain' => 'fanr.gov.ae', 'ar' => 'الهيئة الاتحادية للرقابة النووية', 'en' => 'Federal Authority for Nuclear Regulation', 'scope' => 'federal', 'topics' => ['نووي', 'إشعاع', 'nuclear', 'radiation']],
    ['domain' => 'ncema.gov.ae', 'ar' => 'الهيئة الوطنية لإدارة الطوارئ والأزمات والكوارث', 'en' => 'National Emergency Crisis and Disasters Management Authority', 'scope' => 'federal', 'topics' => ['طوارئ', 'أزمات', 'emergency', 'crisis']],
    ['domain' => 'awqaf.gov.ae', 'ar' => 'الهيئة العامة للشؤون الإسلامية والأوقاف والزكاة', 'en' => 'General Authority of Islamic Affairs, Endowments and Zakat', 'scope' => 'federal', 'topics' => ['أوقاف', 'زكاة', 'مسجد', 'endowment', 'zakat', 'mosque']],
    ['domain' => 'fatwauae.gov.ae', 'ar' => 'مجلس الإمارات للإفتاء الشرعي', 'en' => 'UAE Council for Fatwa', 'scope' => 'federal', 'topics' => ['فتوى', 'fatwa']],
    ['domain' => 'pp.gov.ae', 'ar' => 'النيابة العامة الاتحادية', 'en' => 'Federal Public Prosecution', 'scope' => 'federal', 'topics' => ['نيابة', 'بلاغ', 'prosecution']],
    ['domain' => 'scmc.gov.ae', 'ar' => 'المجلس الأعلى للأمومة والطفولة', 'en' => 'Supreme Council for Motherhood and Childhood', 'scope' => 'federal', 'topics' => ['طفل', 'أمومة', 'child', 'motherhood']],
    ['domain' => 'ehs.gov.ae', 'ar' => 'مؤسسة الإمارات للخدمات الصحية', 'en' => 'Emirates Health Services', 'scope' => 'federal', 'topics' => ['مستشفى', 'مركز صحي', 'hospital', 'clinic']],
    ['domain' => 'ese.gov.ae', 'ar' => 'مؤسسة الإمارات للتعليم المدرسي', 'en' => 'Emirates Schools Establishment', 'scope' => 'federal', 'topics' => ['مدرسة حكومية', 'public school']],
    ['domain' => 'investuae.gov.ae', 'ar' => 'استثمر في الإمارات', 'en' => 'Invest UAE', 'scope' => 'federal', 'topics' => ['استثمار', 'مستثمر', 'invest', 'investor']],
    ['domain' => 'fgic.gov.ae', 'ar' => 'الهيئة الاتحادية للجيولوجيا', 'en' => 'Federal Geographic Information Center', 'scope' => 'federal', 'topics' => ['خرائط', 'جغرافيا', 'maps', 'geographic']],
    ['domain' => 'ncm.ae', 'ar' => 'المركز الوطني للأرصاد', 'en' => 'National Center of Meteorology', 'scope' => 'federal', 'topics' => ['طقس', 'أرصاد', 'weather']],
    ['domain' => 'space.gov.ae', 'ar' => 'وكالة الإمارات للفضاء', 'en' => 'UAE Space Agency', 'scope' => 'federal', 'topics' => ['فضاء', 'space']],
    ['domain' => 'eia.gov.ae', 'ar' => 'جهاز الإمارات للاستثمار', 'en' => 'Emirates Investment Authority', 'scope' => 'federal', 'topics' => ['جهاز الاستثمار', 'sovereign investment']],
    ['domain' => 'gas.gov.ae', 'ar' => 'ديوان المحاسبة', 'en' => 'UAE Accountability Authority', 'scope' => 'federal', 'topics' => ['رقابة مالية', 'audit']],

    // Abu Dhabi.
    ['domain' => 'tamm.abudhabi', 'ar' => 'تم — حكومة أبوظبي', 'en' => 'TAMM — Abu Dhabi Government', 'scope' => 'abu_dhabi', 'topics' => ['أبوظبي', 'abu dhabi', 'خدمات أبوظبي', 'رخصة أبوظبي']],
    ['domain' => 'ecouncil.ae', 'ar' => 'المجلس التنفيذي لإمارة أبوظبي', 'en' => 'Abu Dhabi Executive Council', 'scope' => 'abu_dhabi', 'topics' => ['أبوظبي', 'abu dhabi']],
    ['domain' => 'adjd.gov.ae', 'ar' => 'دائرة القضاء — أبوظبي', 'en' => 'Abu Dhabi Judicial Department', 'scope' => 'abu_dhabi', 'topics' => ['محكمة أبوظبي', 'قضاء أبوظبي', 'abu dhabi court']],
    ['domain' => 'adrec.gov.ae', 'ar' => 'مركز أبوظبي العقاري', 'en' => 'Abu Dhabi Real Estate Centre', 'scope' => 'abu_dhabi', 'topics' => ['عقار أبوظبي', 'إيجار أبوظبي', 'abu dhabi real estate', 'tawtheeq']],
    ['domain' => 'mediaoffice.abudhabi', 'ar' => 'المكتب الإعلامي لحكومة أبوظبي', 'en' => 'Abu Dhabi Media Office', 'scope' => 'abu_dhabi', 'topics' => ['أبوظبي', 'abu dhabi']],

    // Dubai.
    ['domain' => 'dubai.gov.ae', 'ar' => 'حكومة دبي', 'en' => 'Government of Dubai', 'scope' => 'dubai', 'topics' => ['دبي', 'dubai']],
    ['domain' => 'dlp.dubai.gov.ae', 'ar' => 'بوابة تشريعات دبي', 'en' => 'Dubai Legislation Portal', 'scope' => 'dubai', 'topics' => ['قانون دبي', 'تشريع دبي', 'مرسوم دبي', 'dubai law', 'dubai decree']],
    ['domain' => 'legal.dubai.gov.ae', 'ar' => 'دائرة الشؤون القانونية لحكومة دبي', 'en' => 'Government of Dubai Legal Affairs Department', 'scope' => 'dubai', 'topics' => ['دبي', 'قانوني', 'dubai legal']],
    ['domain' => 'dc.gov.ae', 'ar' => 'محاكم دبي', 'en' => 'Dubai Courts', 'scope' => 'dubai', 'topics' => ['محكمة دبي', 'محاكم دبي', 'dubai court']],
    ['domain' => 'dxbpp.gov.ae', 'ar' => 'النيابة العامة بدبي', 'en' => 'Dubai Public Prosecution', 'scope' => 'dubai', 'topics' => ['نيابة دبي', 'dubai prosecution']],
    ['domain' => 'dubailand.gov.ae', 'ar' => 'دائرة الأراضي والأملاك', 'en' => 'Dubai Land Department', 'scope' => 'dubai', 'topics' => ['عقار دبي', 'إيجار دبي', 'إيجاري', 'رسوم نقل', 'dubai real estate', 'ejari', 'rent', 'property']],
    ['domain' => 'mediaoffice.ae', 'ar' => 'المكتب الإعلامي لحكومة دبي', 'en' => 'Government of Dubai Media Office', 'scope' => 'dubai', 'topics' => ['دبي', 'dubai']],

    // Sharjah.
    ['domain' => 'ec.shj.ae', 'ar' => 'المجلس التنفيذي لإمارة الشارقة', 'en' => 'Sharjah Executive Council', 'scope' => 'sharjah', 'topics' => ['الشارقة', 'sharjah']],
    ['domain' => 'ccsharjah.gov.ae', 'ar' => 'المجلس الاستشاري لإمارة الشارقة', 'en' => 'Sharjah Consultative Council', 'scope' => 'sharjah', 'topics' => ['الشارقة', 'sharjah']],

    // The northern emirates.
    ['domain' => 'ajman.ae', 'ar' => 'حكومة عجمان', 'en' => 'Government of Ajman', 'scope' => 'ajman', 'topics' => ['عجمان', 'ajman']],
    ['domain' => 'uaq.ae', 'ar' => 'حكومة أم القيوين', 'en' => 'Government of Umm Al Quwain', 'scope' => 'umm_al_quwain', 'topics' => ['أم القيوين', 'umm al quwain']],
    ['domain' => 'rak.ae', 'ar' => 'حكومة رأس الخيمة', 'en' => 'Government of Ras Al Khaimah', 'scope' => 'ras_al_khaimah', 'topics' => ['رأس الخيمة', 'ras al khaimah']],
    ['domain' => 'fujairah.ae', 'ar' => 'حكومة الفجيرة', 'en' => 'Government of Fujairah', 'scope' => 'fujairah', 'topics' => ['الفجيرة', 'fujairah']],
];
