import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';

export type UiLocale = 'zh-CN' | 'en-US';
export const UI_LOCALE_STORAGE_KEY = 'rmp_ui_lang_v1';

// Each key carries both translations so new UI text cannot ship in just one language.
export const UI_MESSAGES = {
  'common.brand': ['简匠 TailorCV', 'TailorCV'],
  'common.language': ['界面语言', 'Interface language'],
  'common.switchLanguage': ['Switch to English', '切换至简体中文'],
  'common.save': ['保存', 'Save'],
  'common.cancel': ['取消', 'Cancel'],
  'common.close': ['关闭', 'Close'],
  'common.retry': ['重试', 'Try again'],
  'common.remove': ['移除', 'Remove'],
  'common.reset': ['恢复默认', 'Reset to default'],
  'common.loading': ['加载中…', 'Loading…'],
  'common.saved': ['已保存到此浏览器', 'Saved in this browser'],
  'common.saveError': ['保存失败，请检查浏览器存储空间或权限。', 'Could not save. Check your browser’s storage space and permissions.'],
  'common.offline': ['当前处于离线状态', 'You’re offline'],
  'common.error': ['出了点问题，请重试。', 'Something went wrong. Please try again.'],
  'nav.home': ['首页', 'Home'],
  'nav.studio': ['工作台', 'Studio'],
  'nav.ats': ['免费 ATS 体检', 'Free ATS check'],
  'landing.nav.workflow': ['使用流程', 'How it works'],
  'landing.nav.templates': ['简历模板', 'Templates'],
  'landing.nav.pricing': ['免费与 Pro', 'Free and Pro'],
  'landing.hero.title': ['用一份母版，为每个岗位写一份好简历', 'One master résumé. A tailored version for every role.'],
  'landing.hero.description': ['导入旧简历、对齐目标岗位，保留真实经历，导出可检索的 A4 简历。数据默认保存在浏览器。', 'Import your résumé, match it to the job, and export a searchable A4 résumé grounded in your experience. Your work stays in your browser by default.'],
  'landing.hero.openStudio': ['打开工作台', 'Open the studio'],
  'landing.hero.runAts': ['免费体检简历', 'Check my résumé for free'],
  'landing.pain.title': ['把时间花在岗位匹配上', 'Spend your time on the job fit'],
  'landing.pain.versions': ['多份简历反复改，最后找不到哪份是最新版。', 'After editing several copies, it’s hard to tell which one is current.'],
  'landing.pain.evidence': ['JD 关键词不少，真正有证据的内容却容易被埋没。', 'A long job description can bury the experience that actually makes you a fit.'],
  'landing.pain.export': ['排版看起来整齐，招聘系统却未必能读懂。', 'A résumé can look polished and still be hard for an ATS to read.'],
  'landing.features.title': ['从真实履历到可投递简历', 'Turn your experience into an application-ready résumé'],
  'landing.features.master.title': ['一份母版，多份定向简历', 'One master, multiple tailored résumés'],
  'landing.features.master.description': ['集中维护完整履历，再按岗位派生独立版本。', 'Maintain your full experience in one place and create a separate version for each role.'],
  'landing.features.audit.title': ['六维简历体检', 'Six-dimension résumé check'],
  'landing.features.audit.description': ['查看评分、岗位缺口和优先修改建议。', 'See your score, the gaps for this role, and the edits to tackle first.'],
  'landing.features.local.title': ['本地保存，免注册', 'Local storage, no account'],
  'landing.features.local.description': ['调出这台设备上的草稿、母版和历史版本。', 'Access your drafts, master résumé, and version history on this device.'],
  'landing.workflow.title': ['四步完成一份定向简历', 'Tailor a résumé in four steps'],
  'landing.workflow.import.title': ['导入履历', 'Import your résumé'],
  'landing.workflow.import.description': ['上传现有文件或粘贴简历文本，整理成母版。', 'Upload a file or paste résumé text to start your master copy.'],
  'landing.workflow.match.title': ['对齐岗位', 'Check the job fit'],
  'landing.workflow.match.description': ['粘贴招聘描述，查看已经命中的证据和真实缺口。', 'Paste a job description to see what your experience already covers and where gaps remain.'],
  'landing.workflow.refine.title': ['改写重点', 'Refine the relevant experience'],
  'landing.workflow.refine.description': ['按建议突出真实成果，也可自带模型密钥辅助改写。', 'Use the suggestions to highlight real accomplishments, with optional AI editing through your own key.'],
  'landing.workflow.export.title': ['预览并导出', 'Preview and export'],
  'landing.workflow.export.description': ['选用 A4 模板，检查分页后导出 PDF 或 Word。', 'Choose an A4 template, check the page breaks, and export to PDF or Word.'],
  'landing.byok.title': ['自带模型密钥（BYOK）', 'Bring your own API key (BYOK)'],
  'landing.byok.description': ['支持 5 大主流标准协议：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Ollama 原生 /api/chat 与 Google Gemini Native。简历体检无需密钥。', 'Supports 5 standard protocols: OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, local Ollama /api/chat, and Google Gemini Native. The résumé check works without an API key.'],
  'landing.byok.presets': ['常用模型服务预设', 'Popular provider presets'],
  'landing.byok.deepseek': ['DeepSeek 深度求索', 'DeepSeek'],
  'landing.byok.qwen': ['阿里云百炼 · 通义千问', 'Alibaba Cloud Qwen'],
  'landing.byok.kimi': ['月之暗面 · Kimi', 'Moonshot AI · Kimi'],
  'landing.byok.glm': ['智谱 GLM', 'Zhipu GLM'],
  'landing.byok.minimax': ['MiniMax 稀宇科技', 'MiniMax'],
  'landing.byok.other': ['同时内置硅基流动、OpenAI（Chat / Responses）、Anthropic Claude、Google Gemini、自定义兼容网关与本地 Ollama（/api/chat）。', 'Also includes SiliconFlow, OpenAI (Chat / Responses), Anthropic Claude, Google Gemini, custom gateways, and local Ollama (/api/chat).'],
  'landing.templates.title': ['21 套 A4 精排模板', '21 carefully typeset A4 templates'],
  'landing.templates.description': ['4 套免费模板与 17 套 Pro 模板，覆盖校招、技术、设计、管理、学术和双语。', 'Choose from 4 free and 17 Pro templates for early careers, tech, design, leadership, academia, and bilingual applications.'],
  'landing.templates.action': ['到工作台挑选模板', 'Browse templates in the studio'],
  'landing.pricing.title': ['选择适合你的版本', 'Choose your edition'],
  'landing.pricing.free.title': ['免费基础版', 'Free'],
  'landing.pricing.free.price': ['¥0，永久免费', '¥0, free forever'],
  'landing.pricing.free.documents': ['1 份母版 + 1 份定向简历，2 份版本快照', '1 master résumé, 1 tailored résumé, and 2 version snapshots'],
  'landing.pricing.free.features': ['六维体检、4 套模板、单条 BYOK 改写', 'Six-dimension check, 4 templates, and BYOK editing for individual bullets'],
  'landing.pricing.free.export': ['可检索、无水印 PDF，以及原生 Word 导出', 'Searchable, watermark-free PDFs and native Word export'],
  'landing.pricing.free.action': ['免费开始', 'Start for free'],
  'landing.pricing.pro.title': ['商业增强版 Pro', 'Pro'],
  'landing.pricing.pro.price': ['¥8/月或 ¥28 买断', '¥8 per month or ¥28 one-time'],
  'landing.pricing.pro.documents': ['多份岗位定向简历、跨版本对比与 30 份版本快照', 'Multiple tailored résumés, version comparisons, and 30 version snapshots'],
  'landing.pricing.pro.features': ['全部 21 套模板、整份精修、双语翻译和面试准备', 'All 21 templates, full-résumé editing, bilingual translation, and interview prep'],
  'landing.pricing.pro.action': ['查看 Pro 权益', 'Explore Pro'],
  'landing.guardrails.title': ['五条产品承诺', 'Five product commitments'],
  'landing.guardrails.local': ['简历默认留在浏览器，免注册，无云端简历库。', 'Résumés stay in your browser by default, with no sign-up or cloud résumé library.'],
  'landing.guardrails.applications': ['岗位由你选择，简历由你投递。简匠不抓取职位、不代投。', 'You choose the roles and submit your applications. TailorCV does not scrape listings or apply on your behalf.'],
  'landing.guardrails.web': ['专注浏览器工作台，打开网页即可使用。', 'Open the web studio and get to work without installing an app.'],
  'landing.guardrails.keys': ['模型由你选择、密钥由你提供，简匠不预置模型私钥。', 'Choose your model and provide your own key. TailorCV ships without private model keys.'],
  'landing.guardrails.evidence': ['只使用真实履历。基础 PDF 始终为无水印、可检索的矢量文档。', 'Keep résumé claims grounded in real experience. Free PDF export stays searchable, vector-based, and watermark-free.'],
  'landing.footer.tagline': ['本地优先的岗位定制简历工作台', 'A local-first studio for tailoring résumés'],
  'landing.footer.privacy': ['隐私说明', 'Privacy'],
  'landing.footer.source': ['开源代码', 'Source code'],
  'landing.footer.license': ['MIT 开源许可', 'MIT license'],
  'ats.title': ['免费 ATS 简历体检', 'Free ATS résumé check'],
  'ats.description': ['在浏览器内检查简历结构、经历证据和岗位匹配。免登录，无需模型密钥。', 'Check résumé structure, supporting experience, and job fit in your browser. No sign-in or API key required.'],
  'ats.upload': ['上传简历', 'Upload résumé'],
  'ats.uploadHint': ['拖入 PDF 或 DOCX，或点击选择文件。', 'Drop a PDF or DOCX here, or choose a file.'],
  'ats.paste': ['粘贴简历文本', 'Paste résumé text'],
  'ats.pastePlaceholder': ['在这里粘贴简历内容', 'Paste your résumé here'],
  'ats.jd': ['目标岗位描述（选填）', 'Job description (optional)'],
  'ats.jdPlaceholder': ['粘贴 JD，查看岗位关键词与经历证据。', 'Paste a job description to check keywords against your experience.'],
  'ats.analyze': ['开始体检', 'Check résumé'],
  'ats.analyzing': ['正在分析简历…', 'Checking your résumé…'],
  'ats.empty': ['请上传简历文件或粘贴简历文本。', 'Upload a résumé or paste its text to continue.'],
  'ats.parseError': ['此文件无法读取。请换一个文件，或粘贴简历文本。', 'This file could not be read. Try another file or paste the résumé text.'],
  'ats.result.title': ['简历体检结果', 'Résumé check results'],
  'ats.result.overall': ['综合评分', 'Overall score'],
  'ats.result.dimensions': ['六维评分', 'Six-dimension score breakdown'],
  'ats.result.priority': ['优先修改建议', 'Priority edits'],
  'ats.result.keywords': ['岗位关键词', 'Job keywords'],
  'ats.result.matched': ['已体现', 'Covered'],
  'ats.result.missing': ['待补充', 'Missing'],
  'ats.result.extractedText': ['解析出的文本', 'Extracted text'],
  'ats.dimension.ats': ['ATS 与结构完整度', 'ATS readability and structure'],
  'ats.dimension.methodology': ['经历要点结构', 'Experience bullet structure'],
  'ats.dimension.quantification': ['量化指标密度', 'Use of measurable outcomes'],
  'ats.dimension.verbs': ['行动动词力度', 'Strength of action verbs'],
  'ats.dimension.layout': ['A4 版面均衡度', 'A4 layout balance'],
  'ats.dimension.jdAlignment': ['目标岗位契合度', 'Job fit'],
  'ats.cmap.title': ['PDF 字体编码异常，已停止解析', 'PDF parsing stopped due to font encoding'],
  'ats.cmap.description': ['此 PDF 的字符映射可能缺失（CMap）。请粘贴可复制的简历文本，或上传原始 DOCX。', 'This PDF may be missing a character map (CMap). Paste readable text from the résumé or upload the original DOCX.'],
  'ats.importStudio': ['一键导入工作台', 'Import into the studio'],
  'ats.importHint': ['带着这份简历进入工作台，按建议编辑并预览。', 'Take this résumé into the studio to make edits and preview the result.'],
  'studio.header.documents': ['简历库', 'Library'],
  'studio.header.documentsTitle': ['一母多投文档库（管理母版与岗位定制版）', 'Document library (manage master and tailored résumés)'],
  'studio.header.modelSettings': ['模型配置', 'Model settings'],
  'studio.header.edition': ['版本与权益', 'Plans and pricing'],
  'studio.header.editionPro': ['商业版 Pro 授权', 'Pro license active'],
  'studio.header.editionFree': ['免费基础版 / 升级 Pro', 'Free edition / Upgrade to Pro'],
  'studio.header.batchJd': ['多 JD 队列', 'Batch JD'],
  'studio.header.batchJdShort': ['多 JD', 'Batch JD'],
  'studio.header.batchJdTitle': ['多岗位 JD 批量队列初诊与定向派生', 'Batch JD queue diagnostics and tailored branching'],
  'studio.header.bilingual': ['英译/双语', 'Translate'],
  'studio.header.bilingualShort': ['英译', 'Translate'],
  'studio.header.bilingualSyncing': ['同步中…', 'Syncing…'],
  'studio.header.bilingualTitle': ['打开英译/双语对照精译工作台', 'Open English / bilingual translation workbench'],
  'studio.header.bilingualPendingTitle': ['英译/双语工作台（{count} 个区块待同步）', 'English / bilingual workbench ({count} blocks pending)'],
  'studio.header.importShort': ['导入', 'Import'],
  'studio.header.importTitle': ['导入老简历 (PDF / Word / JSON)', 'Import existing résumé (PDF / Word / JSON)'],
  'studio.header.snapshots': ['版本快照', 'Snapshots'],
  'studio.header.snapshotsCount': ['版本快照（{count}/{max}）', 'Snapshots ({count}/{max})'],
  'studio.header.undo': ['撤销', 'Undo'],
  'studio.header.undoEmpty': ['撤销（无可撤销）', 'Undo (none)'],
  'studio.header.redo': ['重做', 'Redo'],
  'studio.header.redoEmpty': ['重做（无可重做）', 'Redo (none)'],
  'studio.header.sampleSwitcher': ['切换场景示例', 'Switch sample preset'],
  'studio.header.sampleImported': ['已导入简历', 'Imported résumé'],
  'studio.header.resumeLocale': ['快速切换简历语言', 'Quick switch résumé language'],
  'studio.header.localeZh': ['中', 'ZH'],
  'studio.header.localeEn': ['EN', 'EN'],
  'studio.header.localeBi': ['双语', 'Bi'],
  'studio.header.exportOther': ['导出其他格式', 'Other export formats'],
  'studio.header.exportGroup': ['导出格式', 'Export formats'],
  'studio.header.exportWord': ['Word 文档 (.docx)', 'Word document (.docx)'],
  'studio.header.exportQuickApply': ['网申字段一键复制', 'Copy application fields'],
  'studio.header.exportSourceJson': ['源码备份 (.json)', 'Source backup (.json)'],
  'studio.header.exportJsonResume': ['JSON Resume v1', 'JSON Resume v1'],
  'studio.header.exportMarkdown': ['Markdown (.md)', 'Markdown (.md)'],
  'studio.header.moreToolsGroup': ['工作台工具', 'Workspace tools'],
  'studio.header.moreNavGroup': ['导航与外观', 'Navigation & appearance'],
  'studio.header.moreSamplesGroup': ['场景示例', 'Sample presets'],
  'studio.header.fonts': ['切片字体', 'Web fonts'],
  'studio.header.backLanding': ['返回官网首页', 'Back to homepage'],
  'studio.header.atsCheck': ['独立 ATS 体检', 'Standalone ATS check'],
  'studio.header.toggleDark': ['切换深色模式', 'Switch to dark mode'],
  'studio.header.toggleLight': ['切换浅色模式', 'Switch to light mode'],
  'studio.header.uiLanguage': ['界面语言（中/EN）', 'UI language (中/EN)'],
  'studio.header.moreActions': ['更多工作台操作', 'More workspace actions'],
  'studio.nav.modeLabel': ['工作台模式', 'Workspace mode'],
  'studio.nav.edit': ['编辑', 'Edit'],
  'studio.nav.editAria': ['内容与改写', 'Edit content'],
  'studio.nav.clinic': ['体检', 'Audit'],
  'studio.nav.clinicAria': ['方法论体检 ({score})', 'Audit & clinic ({score})'],
  'studio.nav.templates': ['模板', 'Templates'],
  'studio.nav.templatesAria': ['模板与精排 ({count})', 'Templates & layout ({count})'],
  'studio.nav.preview': ['预览', 'Preview'],
  'studio.nav.previewAria': ['切换至 A4 实时预览', 'Switch to live A4 preview'],
  'studio.preview.proTryOn': ['Pro 试穿中', 'Pro preview'],
  'studio.preview.fitOnePage': ['一键压至一页', 'Fit 1 page'],
  'studio.preview.resetFit': ['重置压缩', 'Reset fit'],
  'studio.preview.mask': ['脱敏', 'Mask'],
  'studio.preview.masked': ['已脱敏', 'Masked'],
  'studio.preview.metrics': ['指标高亮', 'Metrics'],
  'studio.preview.plain': ['纯文本', 'Plain'],
  'studio.preview.zoomLabel': ['A4 画布缩放比例', 'A4 canvas zoom'],
  'studio.preview.zoomOut': ['缩小画布', 'Zoom out'],
  'studio.preview.zoomIn': ['放大画布', 'Zoom in'],
  'studio.preview.fitStage': ['适屏', 'Fit'],
  'studio.preview.fitStageTitle': ['自动缩放 A4 纸张铺满当前预览区', 'Auto-fit A4 sheet to preview width'],
  'studio.preview.modeSwitch': ['右侧预览视图切换', 'Switch preview view'],
  'studio.preview.sheet': ['实景', 'Sheet'],
  'studio.preview.atsXray': ['ATS 解析透视', 'ATS X-Ray'],
  'studio.preview.atsXrayShort': ['ATS', 'ATS'],
  'studio.preview.exitTryOn': ['退出试穿', 'Exit preview'],
  'studio.preview.switchFreeTemplate': ['切回免费模板', 'Use free template'],
  'studio.quota.title': ['免费版文档库已达上限（{max} 份）', 'Free library limit reached ({max} résumés)'],
  'studio.quota.description': ['为保护你的现有简历与母版，系统未覆写本地数据。请选择如何处理「{label}」：', 'Your existing résumés were preserved. Choose how to handle "{label}":'],
  'studio.quota.keepExisting': ['继续现有简历', 'Keep existing résumé'],
  'studio.quota.replaceCurrent': ['替换当前活动稿', 'Replace active résumé'],
  'studio.quota.upgradePro': ['升级 Pro 解锁无限定向版', 'Upgrade to Pro'],
  'byok.modal.title': ['AI 模型配置（BYOK · 5 大标准协议）', 'AI Model Settings (BYOK · 5 Standard Protocols)'],
  'byok.modal.description': ['密钥仅存本机浏览器直连模型；支持 OpenAI / Responses / Anthropic / Ollama / Gemini 原生协议', 'Keys stay in your browser; supports OpenAI, Responses, Anthropic, Ollama, and Gemini native protocols'],
  'byok.modal.closeLabel': ['关闭模型配置', 'Close model settings'],
  'byok.modal.testConnectivity': ['测试连通', 'Test connection'],
  'byok.modal.testing': ['测试中…', 'Testing…'],
  'byok.modal.fetchModels': ['拉取模型', 'Fetch models'],
  'byok.modal.fetchingModels': ['拉取中', 'Fetching'],
  'studio.tab.target': ['求职定位与 JD', 'Target role and job description'],
  'studio.tab.content': ['简历内容', 'Résumé content'],
  'studio.tab.methodology': ['方法论工坊', 'Writing workshop'],
  'studio.tab.audit': ['ATS 体检', 'ATS check'],
  'studio.tab.layout': ['模板与印前', 'Templates and print'],
  'studio.tab.versions': ['版本历史', 'Version history'],
  'studio.action.import': ['导入旧简历', 'Import a résumé'],
  'studio.action.preview': ['预览简历', 'Preview résumé'],
  'studio.action.saveSnapshot': ['保存版本快照', 'Save a snapshot'],
  'studio.action.duplicate': ['派生定向版', 'Create a tailored version'],
  'studio.action.copyFields': ['复制网申字段', 'Copy application fields'],
  'studio.action.exportPdf': ['导出 PDF', 'Export PDF'],
  'studio.action.exportDocx': ['导出 Word', 'Export Word'],
  'studio.action.exportJson': ['导出 JSON Resume', 'Export JSON Resume'],
  'studio.action.exportMarkdown': ['导出 Markdown', 'Export Markdown'],
  'studio.action.rewrite': ['改写经历要点', 'Rewrite a bullet'],
  'studio.action.translate': ['生成英文版', 'Create an English version'],
  'studio.status.saving': ['正在保存…', 'Saving…'],
  'studio.status.master': ['母版', 'Master résumé'],
  'studio.status.tailored': ['定向版', 'Tailored résumé'],
  'studio.status.documentLimit': ['已达到当前版本的文档上限（{count} 份）。', 'Your edition allows up to {count} documents.'],
  'batch.title': ['多岗位批量体检', 'Batch job description check'],
  'batch.description': ['确定性分析在浏览器中执行，可随时停止。', 'Run rule-based checks in your browser and stop them at any time.'],
  'batch.input': ['粘贴多份岗位描述', 'Paste job descriptions'],
  'batch.inputHint': ['用独立一行的 ---、=== 或「# 岗位：名称」分隔。', 'Separate descriptions with --- or === on its own line, or use a “# 岗位: Job title” heading.'],
  'batch.add': ['加入队列', 'Add to queue'],
  'batch.run': ['开始体检', 'Run checks'],
  'batch.abort': ['停止体检', 'Stop checks'],
  'batch.retry': ['重试分析', 'Retry analysis'],
  'batch.empty': ['队列为空，请先粘贴岗位描述。', 'Paste a job description to get started.'],
  'batch.count': ['队列中有 {count} 个岗位', 'Jobs in queue: {count}'],
  'batch.progress': ['已处理 {completed} / {total} 个岗位', 'Processed {completed} of {total} jobs'],
  'batch.company': ['公司', 'Company'],
  'batch.role': ['岗位', 'Role'],
  'batch.score': ['岗位匹配分', 'Job fit score'],
  'batch.matched': ['已命中关键词', 'Covered keywords'],
  'batch.recoverable': ['可从母版补回', 'Available in your master résumé'],
  'batch.missing': ['真实缺口', 'Remaining gaps'],
  'batch.actions': ['优先修改建议', 'Priority edits'],
  'batch.template': ['推荐模板', 'Suggested template'],
  'batch.createTailored': ['创建定向版', 'Create tailored résumé'],
  'batch.openTailored': ['打开定向版', 'Open tailored résumé'],
  'batch.status.pending': ['待分析', 'Queued'],
  'batch.status.analyzing': ['分析中', 'Checking'],
  'batch.status.done': ['已完成', 'Done'],
  'batch.status.error': ['分析失败', 'Check failed'],
  'batch.status.stopped': ['已停止，完成的结果已保留。', 'Stopped. Completed results are still available.'],
  'fonts.title': ['R2 切片字体', 'R2 web fonts'],
  'fonts.description': ['默认使用本机字体。启用后仅按需加载所用字体切片。', 'Use system fonts by default. Once enabled, web fonts load only the subsets needed for your text.'],
  'fonts.system': ['使用系统字体', 'Use system fonts'],
  'fonts.baseUrl': ['R2 / CDN 基址', 'R2 / CDN base URL'],
  'fonts.baseUrlHint': ['输入 HTTPS 基址。留空可关闭远程字体。', 'Enter an HTTPS base URL. Leave it blank to turn off web fonts.'],
  'fonts.invalidUrl': ['请输入有效的 HTTPS 基址。', 'Enter a valid HTTPS base URL.'],
  'fonts.pack': ['字体包', 'Font pack'],
  'fonts.status.disabled': ['远程字体已关闭', 'Web fonts are off'],
  'fonts.status.loading': ['正在加载字体…', 'Loading font…'],
  'fonts.status.loaded': ['字体已就绪', 'Font ready'],
  'fonts.status.fallback': ['远程字体不可用，已使用系统字体。', 'The web font is unavailable. Using the system font.'],
  'fonts.status.timeout': ['字体加载超时，已使用系统字体。', 'The font took too long to load. Using the system font.'],
} as const satisfies Record<string, readonly [zh: string, en: string]>;

export type UiMessageKey = keyof typeof UI_MESSAGES;
type MessageParameters = Readonly<Record<string, string | number>>;

export function translateUi(locale: UiLocale, key: string, params?: MessageParameters): string {
  const translations = Object.hasOwn(UI_MESSAGES, key) ? UI_MESSAGES[key as UiMessageKey] : undefined;
  const message = translations?.[locale === 'en-US' ? 1 : 0] ?? translations?.[0] ?? key;
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(params, name) ? String(params[name] ?? placeholder) : placeholder,
  );
}

interface I18nValue {
  locale: UiLocale;
  setLocale: (locale: UiLocale) => void;
  toggleLocale: () => void;
  t: (key: string, params?: MessageParameters) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<UiLocale>(() => {
    try {
      if (localStorage.getItem(UI_LOCALE_STORAGE_KEY) === 'en-US') return 'en-US';
    } catch {
      // The locale stays usable in memory when browser storage is unavailable.
    }
    return 'zh-CN';
  });

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
    } catch {
      // Keep the selected locale for this page session.
    }
  }, [locale]);

  const value = useMemo<I18nValue>(() => ({
    locale,
    setLocale,
    toggleLocale: () => setLocale((previous) => previous === 'zh-CN' ? 'en-US' : 'zh-CN'),
    t: (key, params) => translateUi(locale, key, params),
  }), [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used within an I18nProvider.');
  return context;
}

export function useOptionalI18n(): I18nValue | null {
  return useContext(I18nContext);
}
