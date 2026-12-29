import type { Language } from "./i18n";
import type { ToolId } from "./tools";

/**
 * Below-the-fold help for each tool page: steps, limits, questions and related guides.
 * Every claim here must match the tool's code (AGENTS.md "Public claims must match the code").
 * The English copy also feeds the tool page's FAQPage JSON-LD.
 */
export type ToolGuideCopy = {
  heading: string;
  steps: readonly { title: string; body: string }[];
  notes: readonly string[];
  faqs: readonly { q: string; a: string }[];
};

export type ToolGuide = {
  en: ToolGuideCopy;
  hi: ToolGuideCopy;
  /** Article slugs under /articles/ that answer follow-up questions. */
  guides: readonly string[];
};

const ORIGINAL_EN = "Your original file is never changed; every download is a new PDF.";
const ORIGINAL_HI = "आपकी मूल फाइल कभी नहीं बदलती; हर डाउनलोड एक नई पीडीएफ होती है।";
const LOCAL_EN = "Processing runs in your browser and the file stays on your device.";
const LOCAL_HI = "काम आपके ब्राउज़र में होता है और फाइल आपके डिवाइस पर ही रहती है।";

export const TOOL_GUIDES: Record<ToolId, ToolGuide> = {
  edit: {
    guides: ["how-to-edit-hindi-pdf", "fix-broken-hindi-fonts-in-pdf", "kruti-dev-to-unicode-hindi-pdf-editor"],
    en: {
      heading: "How to edit a Hindi PDF",
      steps: [
        { title: "Open your PDF", body: "Select or drop a PDF. Text lines are found from the file itself, and scanned pages are read with text recognition in your browser." },
        { title: "Tap text and type", body: "Tap a line to change it, or add new text anywhere. Type Hindi with any Unicode keyboard or in Roman letters; conjuncts and matras stay joined." },
        { title: "Download a new PDF", body: "Pages you did not touch are copied unchanged. Replaced words are removed from the page and your new words are placed in their spot." },
      ],
      notes: [
        LOCAL_EN,
        "New words are drawn as images, so they are not searchable or selectable.",
        "Any edit invalidates a digital signature on the document.",
        "KrutiDev pages are converted to Unicode and every line is shown for your review. Other legacy fonts stay blocked.",
      ],
      faqs: [
        { q: "Can I edit a scanned Hindi PDF?", a: "Yes. Scanned pages are read with text recognition in your browser. Replaced text is cleaned from the scan and your new words are placed on the page." },
        { q: "Why do my matras stay joined here?", a: "Every new line of Hindi is drawn by the browser's own text-shaping engine, the same one that shows Hindi web pages, so conjuncts like क्ष, त्र and ज्ञ come out correct." },
        { q: "Can I change an admit card or a mark sheet?", a: "No. Do not alter documents issued by an authority. Ask the issuing office for a correction, or use its correction window." },
      ],
    },
    hi: {
      heading: "हिंदी पीडीएफ कैसे एडिट करें",
      steps: [
        { title: "पीडीएफ खोलें", body: "पीडीएफ चुनें या यहाँ छोड़ें। टेक्स्ट लाइनें फाइल से पढ़ी जाती हैं, और स्कैन पेज आपके ब्राउज़र में टेक्स्ट पहचान से पढ़े जाते हैं।" },
        { title: "टेक्स्ट पर टैप करके लिखें", body: "किसी लाइन पर टैप करके उसे बदलें या कहीं भी नया टेक्स्ट जोड़ें। किसी भी यूनिकोड कीबोर्ड या रोमन अक्षरों में हिंदी लिखें; संयुक्ताक्षर और मात्राएं जुड़ी रहती हैं।" },
        { title: "नई पीडीएफ डाउनलोड करें", body: "जिन पेजों को आपने नहीं छुआ वे जैसे थे वैसे रहते हैं। बदले गए शब्द पेज से हटाए जाते हैं और नए शब्द उसी जगह लगते हैं।" },
      ],
      notes: [
        LOCAL_HI,
        "नए शब्द इमेज के रूप में बनते हैं, इसलिए उन्हें खोजा या चुना नहीं जा सकता।",
        "कोई भी बदलाव दस्तावेज़ के डिजिटल हस्ताक्षर को अमान्य कर देता है।",
        "कृतिदेव पेज यूनिकोड में बदले जाते हैं और हर लाइन आपकी जाँच के लिए दिखाई जाती है। बाकी पुराने फॉन्ट बंद रहते हैं।",
      ],
      faqs: [
        { q: "क्या स्कैन की गई हिंदी पीडीएफ एडिट हो सकती है?", a: "हाँ। स्कैन पेज आपके ब्राउज़र में टेक्स्ट पहचान से पढ़े जाते हैं। बदला गया टेक्स्ट स्कैन से साफ किया जाता है और नए शब्द पेज पर लगते हैं।" },
        { q: "यहाँ मात्राएं क्यों नहीं टूटतीं?", a: "हर नई हिंदी लाइन ब्राउज़र का वही शेपिंग इंजन बनाता है जो हिंदी वेब पेज दिखाता है, इसलिए क्ष, त्र और ज्ञ जैसे संयुक्ताक्षर सही बनते हैं।" },
        { q: "क्या मैं एडमिट कार्ड या अंक तालिका बदल सकता हूँ?", a: "नहीं। किसी विभाग द्वारा जारी दस्तावेज़ में बदलाव न करें। सुधार के लिए जारी करने वाले कार्यालय या उसकी सुधार विंडो का इस्तेमाल करें।" },
      ],
    },
  },
  sign: {
    guides: ["parimarjan-plus-affidavit-pdf-guide", "name-correction-application-and-affidavit-guide"],
    en: {
      heading: "How to sign a PDF",
      steps: [
        { title: "Open your PDF", body: "Select the document you need to sign." },
        { title: "Make your signature", body: "Draw it, type your name in Hindi or English, or upload a photo of your signature." },
        { title: "Place it and download", body: "Drag it into place on one page, or put it on every page or chosen pages at the same spot, then download the signed copy." },
      ],
      notes: [
        LOCAL_EN,
        "This adds an electronic signature image, not a certificate-based digital signature.",
        ORIGINAL_EN,
      ],
      faqs: [
        { q: "Is this a digital signature?", a: "No. It places an image of your signature on the page. Offices that require a certificate-based digital signature (DSC) need a different tool." },
        { q: "Can I sign every page at once?", a: "Yes. Choose every page or a set of pages and the signature goes to the same spot on each. You can still move it on any single page." },
      ],
    },
    hi: {
      heading: "पीडीएफ पर हस्ताक्षर कैसे करें",
      steps: [
        { title: "पीडीएफ खोलें", body: "वह दस्तावेज़ चुनें जिस पर हस्ताक्षर करना है।" },
        { title: "हस्ताक्षर बनाएं", body: "हाथ से बनाएं, हिंदी या अंग्रेज़ी में अपना नाम लिखें, या अपने हस्ताक्षर की फोटो लगाएं।" },
        { title: "लगाएं और डाउनलोड करें", body: "एक पेज पर खींचकर रखें, या हर पेज या चुने हुए पेजों पर एक ही जगह लगाएं, फिर हस्ताक्षर वाली कॉपी डाउनलोड करें।" },
      ],
      notes: [
        LOCAL_HI,
        "यह हस्ताक्षर की इमेज लगाता है, प्रमाणपत्र वाला डिजिटल हस्ताक्षर नहीं।",
        ORIGINAL_HI,
      ],
      faqs: [
        { q: "क्या यह डिजिटल हस्ताक्षर है?", a: "नहीं। यह पेज पर आपके हस्ताक्षर की इमेज लगाता है। जहाँ प्रमाणपत्र वाला डिजिटल हस्ताक्षर (DSC) चाहिए, वहाँ अलग टूल लगेगा।" },
        { q: "क्या एक साथ हर पेज पर हस्ताक्षर हो सकते हैं?", a: "हाँ। हर पेज या कुछ पेज चुनें, हस्ताक्षर हर पेज पर एक ही जगह लगेगा। किसी एक पेज पर आप उसे अलग से खिसका भी सकते हैं।" },
      ],
    },
  },
  "fill-form": {
    guides: ["swapramanit-ghoshna-patra-edistrict-hindi-pdf", "parimarjan-plus-affidavit-pdf-guide"],
    en: {
      heading: "How to fill a PDF form in Hindi",
      steps: [
        { title: "Open the form", body: "Select a PDF that has its own fillable fields." },
        { title: "Type your answers", body: "Fill each field in Hindi or English, tick boxes and pick options from lists." },
        { title: "Download the filled copy", body: "Hindi answers are drawn so they look right in any PDF reader." },
      ],
      notes: [
        LOCAL_EN,
        "Forms without fillable fields can be filled with Add text in the Edit tool.",
        ORIGINAL_EN,
      ],
      faqs: [
        { q: "My form says it has no fillable fields. What now?", a: "The PDF is a flat page. Open it in the Edit tool and use Add text to type your answers where they belong." },
        { q: "Will my Hindi answers break in other PDF readers?", a: "No. Each Hindi answer is drawn in the browser with correct shaping before it is saved into the form." },
      ],
    },
    hi: {
      heading: "पीडीएफ फॉर्म हिंदी में कैसे भरें",
      steps: [
        { title: "फॉर्म खोलें", body: "ऐसी पीडीएफ चुनें जिसमें भरने लायक खाने हों।" },
        { title: "जवाब लिखें", body: "हर खाने को हिंदी या अंग्रेज़ी में भरें, बॉक्स पर टिक करें और सूची से विकल्प चुनें।" },
        { title: "भरी हुई कॉपी डाउनलोड करें", body: "हिंदी जवाब इस तरह बनते हैं कि हर पीडीएफ रीडर में सही दिखें।" },
      ],
      notes: [
        LOCAL_HI,
        "जिस फॉर्म में भरने लायक खाने नहीं हैं, उसे एडिट टूल में टेक्स्ट जोड़ें से भरें।",
        ORIGINAL_HI,
      ],
      faqs: [
        { q: "फॉर्म में भरने लायक खाने नहीं हैं, अब क्या करें?", a: "यह सपाट पीडीएफ है। इसे एडिट टूल में खोलें और टेक्स्ट जोड़ें से सही जगह पर जवाब लिखें।" },
        { q: "क्या दूसरे पीडीएफ रीडर में मेरे हिंदी जवाब टूटेंगे?", a: "नहीं। हर हिंदी जवाब फॉर्म में सेव होने से पहले ब्राउज़र में सही शेपिंग के साथ बनाया जाता है।" },
      ],
    },
  },
  translate: {
    guides: ["translate-hindi-pdf-to-english"],
    en: {
      heading: "How to translate a Hindi PDF",
      steps: [
        { title: "Open your PDF", body: "The tool reads the Hindi or English text on each page." },
        { title: "Approve and translate", body: "After you confirm, the detected lines are sent to our translation service. Hard-to-read scanned pages may send page images for AI text recognition." },
        { title: "Download and review", body: "A new PDF with the translation in place downloads. Read it before you use it." },
      ],
      notes: [
        "Translation sends text, and for hard scans page images, to our server only after you approve it.",
        "Machine translation can be wrong. Review names, numbers and legal terms.",
        ORIGINAL_EN,
      ],
      faqs: [
        { q: "Is my PDF uploaded for translation?", a: "Only the detected text lines are sent, and only after you confirm. Opening and reading the PDF happen in your browser." },
        { q: "Can I correct the translation?", a: "Yes. Open the translated PDF in the Edit tool and tap any line to change it." },
      ],
    },
    hi: {
      heading: "हिंदी पीडीएफ का अनुवाद कैसे करें",
      steps: [
        { title: "पीडीएफ खोलें", body: "टूल हर पेज का हिंदी या अंग्रेज़ी टेक्स्ट पढ़ता है।" },
        { title: "मंज़ूरी दें और अनुवाद करें", body: "आपकी पुष्टि के बाद पहचानी गई लाइनें हमारी अनुवाद सेवा को भेजी जाती हैं। मुश्किल स्कैन पेजों की इमेज AI टेक्स्ट पहचान के लिए जा सकती है।" },
        { title: "डाउनलोड करें और जाँचें", body: "अनुवाद लगी हुई नई पीडीएफ डाउनलोड होती है। इस्तेमाल से पहले उसे पढ़ लें।" },
      ],
      notes: [
        "अनुवाद के लिए टेक्स्ट, और मुश्किल स्कैन के लिए पेज इमेज, आपकी मंज़ूरी के बाद ही हमारे सर्वर को जाते हैं।",
        "मशीन अनुवाद गलत हो सकता है। नाम, अंक और कानूनी शब्द ज़रूर जाँचें।",
        ORIGINAL_HI,
      ],
      faqs: [
        { q: "क्या अनुवाद के लिए मेरी पीडीएफ अपलोड होती है?", a: "सिर्फ पहचानी गई टेक्स्ट लाइनें भेजी जाती हैं, और वह भी आपकी पुष्टि के बाद। पीडीएफ खोलना और पढ़ना आपके ब्राउज़र में होता है।" },
        { q: "क्या मैं अनुवाद सुधार सकता हूँ?", a: "हाँ। अनुवादित पीडीएफ को एडिट टूल में खोलें और किसी भी लाइन पर टैप करके बदलें।" },
      ],
    },
  },
  merge: {
    guides: ["merge-multiple-hindi-pdf-files-online"],
    en: {
      heading: "How to merge PDF files",
      steps: [
        { title: "Add your PDFs", body: "Select or drop two or more PDF files." },
        { title: "Set the order", body: "Move files up or down until they are in the order you want." },
        { title: "Download one PDF", body: "The pages are joined into a new file in that order." },
      ],
      notes: [LOCAL_EN, "Hindi text keeps its original fonts because pages are copied, not redrawn.", ORIGINAL_EN],
      faqs: [
        { q: "Will merging break my Hindi text?", a: "No. Merging copies each page as it is, so the text, fonts and layout stay unchanged." },
        { q: "Are my files uploaded?", a: "No. Merging runs in your browser." },
      ],
    },
    hi: {
      heading: "पीडीएफ फाइलें कैसे जोड़ें",
      steps: [
        { title: "पीडीएफ जोड़ें", body: "दो या ज़्यादा पीडीएफ फाइलें चुनें या यहाँ छोड़ें।" },
        { title: "क्रम तय करें", body: "फाइलों को ऊपर या नीचे करके अपना क्रम बनाएं।" },
        { title: "एक पीडीएफ डाउनलोड करें", body: "पेज उसी क्रम में एक नई फाइल में जुड़ जाते हैं।" },
      ],
      notes: [LOCAL_HI, "पेज कॉपी होते हैं, दोबारा नहीं बनते, इसलिए हिंदी टेक्स्ट के फॉन्ट वैसे ही रहते हैं।", ORIGINAL_HI],
      faqs: [
        { q: "क्या जोड़ने से हिंदी टेक्स्ट टूटेगा?", a: "नहीं। हर पेज जैसा है वैसा कॉपी होता है, इसलिए टेक्स्ट, फॉन्ट और लेआउट नहीं बदलते।" },
        { q: "क्या मेरी फाइलें अपलोड होती हैं?", a: "नहीं। फाइलें आपके ब्राउज़र में ही जुड़ती हैं।" },
      ],
    },
  },
  split: {
    guides: ["merge-multiple-hindi-pdf-files-online"],
    en: {
      heading: "How to split a PDF",
      steps: [
        { title: "Open your PDF", body: "Select the file you want to take pages from." },
        { title: "Choose the pages", body: "Type the pages to keep, such as 1-3, 5. They are saved in the order you type them." },
        { title: "Download the new PDF", body: "Those pages are saved as a separate file." },
      ],
      notes: [LOCAL_EN, "Pages are copied as they are, so text stays searchable.", ORIGINAL_EN],
      faqs: [
        { q: "Can I take out just one page?", a: "Yes. Type just that page number." },
        { q: "Can I delete or rotate pages?", a: "Yes, in the Edit tool: open the Pages panel to turn, move, delete or add blank pages." },
      ],
    },
    hi: {
      heading: "पीडीएफ के पेज अलग कैसे करें",
      steps: [
        { title: "पीडीएफ खोलें", body: "वह फाइल चुनें जिससे पेज निकालने हैं।" },
        { title: "पेज चुनें", body: "रखने वाले पेज लिखें, जैसे 1-3, 5। वे उसी क्रम में सेव होते हैं जिसमें आप लिखते हैं।" },
        { title: "नई पीडीएफ डाउनलोड करें", body: "वे पेज एक अलग फाइल में सेव हो जाते हैं।" },
      ],
      notes: [LOCAL_HI, "पेज जैसे हैं वैसे कॉपी होते हैं, इसलिए टेक्स्ट खोजा जा सकता है।", ORIGINAL_HI],
      faqs: [
        { q: "क्या सिर्फ एक पेज निकाल सकते हैं?", a: "हाँ। बस उस पेज का नंबर लिखें।" },
        { q: "क्या पेज हटाए या घुमाए जा सकते हैं?", a: "हाँ, एडिट टूल में: पेज पैनल खोलकर पेज घुमाएं, खिसकाएं, हटाएं या खाली पेज जोड़ें।" },
      ],
    },
  },
  compress: {
    guides: ["compress-scanned-hindi-pdf-without-blur", "pdf-size-kam-kaise-kare-100kb-sarkari-form"],
    en: {
      heading: "How to compress a PDF",
      steps: [
        { title: "Open your PDF", body: "Select the file you need to make smaller." },
        { title: "Pick a size or quality", body: "Choose a largest size, such as under 200 KB, or set the image quality yourself." },
        { title: "Download and check", body: "Open the smaller file and make sure the text is still clear before you upload it." },
      ],
      notes: [
        LOCAL_EN,
        "If repacking the file alone makes it small enough, the text stays searchable. Otherwise pages become images and the text is not searchable.",
        "Small Hindi text blurs first at low quality, so check it before uploading to a portal.",
      ],
      faqs: [
        { q: "Can it make my PDF under 100 KB?", a: "Choose Under 100 KB. The tool keeps the sharpest version that fits. Long or detailed PDFs may not get that small while staying readable; the tool then tells you the smallest size it reached and downloads nothing." },
        { q: "Why is the text no longer selectable?", a: "When pages are turned into images, the text goes with them. Keep the original file if you need searchable text." },
      ],
    },
    hi: {
      heading: "पीडीएफ का साइज कैसे कम करें",
      steps: [
        { title: "पीडीएफ खोलें", body: "वह फाइल चुनें जिसे छोटा करना है।" },
        { title: "साइज या क्वालिटी चुनें", body: "सबसे बड़ा साइज चुनें, जैसे 200 KB से कम, या इमेज क्वालिटी खुद तय करें।" },
        { title: "डाउनलोड करें और जाँचें", body: "छोटी फाइल खोलें और अपलोड से पहले देख लें कि टेक्स्ट साफ है।" },
      ],
      notes: [
        LOCAL_HI,
        "अगर फाइल दोबारा पैक करने से ही काफी छोटी हो जाए, तो टेक्स्ट खोजने लायक रहता है। नहीं तो पेज इमेज बनते हैं और टेक्स्ट खोजा नहीं जा सकता।",
        "कम क्वालिटी पर छोटा हिंदी टेक्स्ट सबसे पहले धुंधला होता है, इसलिए पोर्टल पर अपलोड से पहले जाँचें।",
      ],
      faqs: [
        { q: "क्या पीडीएफ 100 KB से कम हो सकती है?", a: "100 KB से कम चुनें। टूल इस साइज में आने वाली सबसे साफ कॉपी बनाता है। लंबी या बारीक पीडीएफ पढ़ने लायक रहते हुए इतनी छोटी नहीं भी हो सकती; तब टूल बताता है कि सबसे छोटा साइज कितना बना और कुछ डाउनलोड नहीं करता।" },
        { q: "टेक्स्ट अब चुना क्यों नहीं जाता?", a: "पेज इमेज बनने पर टेक्स्ट भी इमेज बन जाता है। खोजने लायक टेक्स्ट चाहिए तो मूल फाइल रखें।" },
      ],
    },
  },
  "pdf-to-word": {
    guides: ["kruti-dev-to-unicode-hindi-pdf-editor", "fix-broken-hindi-fonts-in-pdf"],
    en: {
      heading: "How to convert a Hindi PDF to Word",
      steps: [
        { title: "Open your PDF", body: "Select a Hindi or English PDF, typed or scanned." },
        { title: "Let it read the pages", body: "Text comes from the PDF, or from text recognition on your device for scanned pages." },
        { title: "Download the .docx", body: "Tables become Word tables, whether the PDF draws their lines or only lines up the text, and pictures come along in reading order." },
      ],
      notes: [LOCAL_EN, "Check the Word file against the PDF: recognised text from scans can contain mistakes."],
      faqs: [
        { q: "Does it work on scanned Hindi PDFs?", a: "Yes. Scanned pages are read with text recognition in your browser, and ruled tables on scans become Word tables." },
        { q: "Will the Word file look exactly like the PDF?", a: "Close, not identical. Text, tables and pictures follow the reading order; complex layouts may need tidying in Word." },
      ],
    },
    hi: {
      heading: "हिंदी पीडीएफ को वर्ड में कैसे बदलें",
      steps: [
        { title: "पीडीएफ खोलें", body: "टाइप की हुई या स्कैन की गई हिंदी या अंग्रेज़ी पीडीएफ चुनें।" },
        { title: "पेज पढ़ने दें", body: "टेक्स्ट पीडीएफ से, या स्कैन पेज के लिए आपके डिवाइस पर टेक्स्ट पहचान से आता है।" },
        { title: ".docx डाउनलोड करें", body: "टेबल वर्ड टेबल बनती हैं, चाहे पीडीएफ में उनकी लाइनें बनी हों या सिर्फ टेक्स्ट कॉलम में सजा हो, और तस्वीरें पढ़ने के क्रम में आती हैं।" },
      ],
      notes: [LOCAL_HI, "वर्ड फाइल को पीडीएफ से मिलाकर देखें: स्कैन से पहचाने गए टेक्स्ट में गलतियाँ हो सकती हैं।"],
      faqs: [
        { q: "क्या यह स्कैन की गई हिंदी पीडीएफ पर काम करता है?", a: "हाँ। स्कैन पेज आपके ब्राउज़र में टेक्स्ट पहचान से पढ़े जाते हैं, और स्कैन पर लाइनों वाली टेबल वर्ड टेबल बनती हैं।" },
        { q: "क्या वर्ड फाइल बिल्कुल पीडीएफ जैसी दिखेगी?", a: "काफी मिलती-जुलती, पर हूबहू नहीं। टेक्स्ट, टेबल और तस्वीरें पढ़ने के क्रम में आती हैं; जटिल लेआउट को वर्ड में थोड़ा ठीक करना पड़ सकता है।" },
      ],
    },
  },
  "word-to-pdf": {
    guides: ["e-stamp-paper-par-hindi-matter-print-margin-guide", "fix-broken-hindi-fonts-in-pdf"],
    en: {
      heading: "How to convert Word to PDF with Hindi text",
      steps: [
        { title: "Open your .docx", body: "Select a Word file with Hindi or English text." },
        { title: "Preview the pages", body: "The document is laid out in your browser so Hindi stays joined." },
        { title: "Save the PDF", body: "Download an image PDF, or use Save as PDF for selectable text." },
      ],
      notes: [LOCAL_EN, "Image PDFs look the same everywhere but their text is not selectable."],
      faqs: [
        { q: "Which option should I pick?", a: "Choose the image PDF when it must look identical on every device. Choose Save as PDF when people need to select or search the text." },
        { q: "Does it support old .doc files?", a: "No. Save the document as .docx in Word first." },
      ],
    },
    hi: {
      heading: "हिंदी टेक्स्ट वाली वर्ड फाइल को पीडीएफ में कैसे बदलें",
      steps: [
        { title: ".docx खोलें", body: "हिंदी या अंग्रेज़ी टेक्स्ट वाली वर्ड फाइल चुनें।" },
        { title: "पेज देखें", body: "दस्तावेज़ आपके ब्राउज़र में बनता है ताकि हिंदी जुड़ी रहे।" },
        { title: "पीडीएफ सेव करें", body: "इमेज पीडीएफ डाउनलोड करें, या चुनने लायक टेक्स्ट के लिए पीडीएफ सेव करें चुनें।" },
      ],
      notes: [LOCAL_HI, "इमेज पीडीएफ हर जगह एक जैसी दिखती है, पर उसका टेक्स्ट चुना नहीं जा सकता।"],
      faqs: [
        { q: "कौन सा विकल्प चुनें?", a: "हर डिवाइस पर हूबहू दिखनी चाहिए तो इमेज पीडीएफ चुनें। टेक्स्ट चुनना या खोजना हो तो पीडीएफ सेव करें चुनें।" },
        { q: "क्या पुरानी .doc फाइलें चलती हैं?", a: "नहीं। पहले वर्ड में फाइल को .docx के रूप में सेव करें।" },
      ],
    },
  },
  organize: {
    guides: ["merge-multiple-hindi-pdf-files-online"],
    en: {
      heading: "How to organize PDF pages",
      steps: [
        { title: "Open your PDF", body: "Select the file. The Pages panel opens with every page." },
        { title: "Arrange the pages", body: "Turn pages left or right, move them earlier or later, delete pages, or add a blank page after any page." },
        { title: "Download a new PDF", body: "Your changes are saved to a new file. You can also undo a page change before downloading." },
      ],
      notes: [
        LOCAL_EN,
        "Turn pages before you edit their text; a page with text edits cannot be turned.",
        ORIGINAL_EN,
      ],
      faqs: [
        { q: "Can I delete pages from a PDF?", a: "Yes. Open the PDF, delete the pages you do not need in the Pages panel, and download the new file." },
        { q: "Can I rotate just one page?", a: "Yes. Each page has its own turn buttons, so you can fix a single sideways scan." },
        { q: "How do I combine pages from two PDFs?", a: "Use Merge PDF to join the files first, then organize the pages of the merged file here." },
      ],
    },
    hi: {
      heading: "पीडीएफ के पेज कैसे व्यवस्थित करें",
      steps: [
        { title: "पीडीएफ खोलें", body: "फाइल चुनें। पेज पैनल सभी पेजों के साथ खुलता है।" },
        { title: "पेज व्यवस्थित करें", body: "पेज बाएं या दाएं घुमाएं, आगे या पीछे करें, हटाएं, या किसी भी पेज के बाद खाली पेज जोड़ें।" },
        { title: "नई पीडीएफ डाउनलोड करें", body: "बदलाव एक नई फाइल में सेव होते हैं। डाउनलोड से पहले पेज का बदलाव वापस भी ले सकते हैं।" },
      ],
      notes: [
        LOCAL_HI,
        "टेक्स्ट एडिट करने से पहले पेज घुमाएं; जिस पेज पर टेक्स्ट बदला गया है वह घूम नहीं सकता।",
        ORIGINAL_HI,
      ],
      faqs: [
        { q: "क्या पीडीएफ से पेज हटाए जा सकते हैं?", a: "हाँ। पीडीएफ खोलें, पेज पैनल में ज़रूरत न वाले पेज हटाएं और नई फाइल डाउनलोड करें।" },
        { q: "क्या सिर्फ एक पेज घुमा सकते हैं?", a: "हाँ। हर पेज के अपने घुमाने वाले बटन हैं, इसलिए किसी एक टेढ़े स्कैन को ठीक कर सकते हैं।" },
        { q: "दो पीडीएफ के पेज कैसे मिलाएं?", a: "पहले पीडीएफ जोड़ें टूल से फाइलें जोड़ें, फिर जुड़ी हुई फाइल के पेज यहाँ व्यवस्थित करें।" },
      ],
    },
  },
  krutidev: {
    guides: ["kruti-dev-to-unicode-hindi-pdf-editor", "mangal-to-kruti-dev-converter", "fix-broken-hindi-fonts-in-pdf"],
    en: {
      heading: "How to convert a KrutiDev PDF to Unicode",
      steps: [
        { title: "Open the KrutiDev PDF", body: "Select a PDF typed in KrutiDev or DevLys. The fonts on each page are checked first." },
        { title: "Let it convert and check", body: "Text in KrutiDev fonts is converted to Unicode Hindi and compared with text recognition of the page. Where they disagree, the recognised text is used." },
        { title: "Download the Word file", body: "You get a .docx with Unicode Hindi you can copy, search and edit, with tables and pictures in reading order." },
      ],
      notes: [
        LOCAL_EN,
        "Pages in other old fonts (Chanakya, Shivaji, Walkman-Chanakya and others) are read by text recognition instead of being converted.",
        "Proofread names, numbers and conjuncts before you use the text.",
      ],
      faqs: [
        { q: "What is the difference between KrutiDev and Unicode?", a: "KrutiDev draws Hindi letters on top of English key codes, so copied text turns into gibberish like 'fgUnh'. Unicode stores real Hindi letters that work in search, email, WhatsApp and every font." },
        { q: "Can I keep editing the PDF instead?", a: "Yes. Open it in Edit PDF: KrutiDev lines are converted for display and you are asked to review them before you change any line." },
        { q: "Does it support Chanakya or Shivaji fonts?", a: "Not as a conversion. Those pages are read by text recognition, which works but can make more mistakes, so check them carefully." },
      ],
    },
    hi: {
      heading: "कृतिदेव पीडीएफ को यूनिकोड में कैसे बदलें",
      steps: [
        { title: "कृतिदेव पीडीएफ खोलें", body: "कृतिदेव या देवलिस में टाइप की गई पीडीएफ चुनें। पहले हर पेज के फॉन्ट जाँचे जाते हैं।" },
        { title: "बदलने और जाँचने दें", body: "कृतिदेव फॉन्ट का टेक्स्ट यूनिकोड हिंदी में बदला जाता है और पेज की टेक्स्ट पहचान से मिलाया जाता है। जहाँ दोनों अलग हों, पहचाना गया टेक्स्ट लिया जाता है।" },
        { title: "वर्ड फाइल डाउनलोड करें", body: "आपको यूनिकोड हिंदी वाली .docx मिलती है जिसे कॉपी, खोज और एडिट कर सकते हैं, साथ में टेबल और तस्वीरें पढ़ने के क्रम में।" },
      ],
      notes: [
        LOCAL_HI,
        "दूसरे पुराने फॉन्ट (चाणक्य, शिवाजी, वॉकमैन-चाणक्य आदि) वाले पेज बदले नहीं जाते, टेक्स्ट पहचान से पढ़े जाते हैं।",
        "टेक्स्ट इस्तेमाल करने से पहले नाम, अंक और संयुक्ताक्षर ज़रूर जाँचें।",
      ],
      faqs: [
        { q: "कृतिदेव और यूनिकोड में क्या फर्क है?", a: "कृतिदेव अंग्रेज़ी कीबोर्ड के कोड पर हिंदी अक्षर दिखाता है, इसलिए कॉपी करने पर 'fgUnh' जैसा बेमतलब टेक्स्ट आता है। यूनिकोड असली हिंदी अक्षर रखता है जो खोज, ईमेल, व्हाट्सऐप और हर फॉन्ट में चलते हैं।" },
        { q: "क्या पीडीएफ को ही एडिट करते रह सकते हैं?", a: "हाँ। इसे एडिट टूल में खोलें: कृतिदेव लाइनें दिखाने के लिए बदली जाती हैं और किसी लाइन को बदलने से पहले आपसे जाँचने को कहा जाता है।" },
        { q: "क्या चाणक्य या शिवाजी फॉन्ट बदलते हैं?", a: "बदलाव के रूप में नहीं। ऐसे पेज टेक्स्ट पहचान से पढ़े जाते हैं, जो काम करती है पर ज़्यादा गलतियाँ कर सकती है, इसलिए ध्यान से जाँचें।" },
      ],
    },
  },
  "resize-image": {
    guides: ["pdf-size-kam-kaise-kare-100kb-sarkari-form", "compress-scanned-hindi-pdf-without-blur"],
    en: {
      heading: "How to resize a photo or signature for an online form",
      steps: [
        { title: "Open your photo or signature", body: "Select a JPG, PNG or WebP image: a passport-style photo, or a signature on white paper photographed with your phone." },
        { title: "Enter the form's size and KB limits", body: "Type the width and height from the notice, in cm (with the dpi it names) or in pixels, and its smallest and largest file size in KB. Choose whether to crop the edges or keep the whole image with a white border." },
        { title: "Resize and download", body: "Check the preview, its size in pixels and KB, then download the JPG." },
      ],
      notes: [
        "Processing runs in your browser and your image stays on your device.",
        "The tool picks the best JPG quality that fits under your largest size. If a range cannot be reached at that width and height, it says so and gives the closest file.",
        "Signature mode turns light paper white and darkens the ink, so shadows and grey paper do not show.",
        "There are no exam presets: limits differ by exam and year, so use the numbers printed in your own notice.",
      ],
      faqs: [
        { q: "What size do SSC, UPSC or railway forms need?", a: "Each recruitment notice prints its own photo and signature size and KB limits, and they change between exams and years. Enter the numbers from your notice." },
        { q: "My notice gives size in cm. Which dpi should I use?", a: "Use the dpi the notice names. If it names none, 200 dpi is a common choice; the tool shows the result in pixels so you can compare." },
        { q: "Why is my file smaller than the minimum KB?", a: "Plain images compress very well. The tool already uses full quality in that case; check whether the form truly needs a minimum, or use a larger width and height if it allows." },
        { q: "Is my photo uploaded?", a: "No. The resizing happens in your browser and the photo stays on your device." },
      ],
    },
    hi: {
      heading: "ऑनलाइन फॉर्म के लिए फोटो या हस्ताक्षर का साइज कैसे बदलें",
      steps: [
        { title: "फोटो या हस्ताक्षर खोलें", body: "JPG, PNG या WebP फोटो चुनें: पासपोर्ट जैसी फोटो, या फोन से खींचा सफेद कागज़ पर किया हस्ताक्षर।" },
        { title: "फॉर्म का साइज और KB लिखें", body: "सूचना में दी चौड़ाई और ऊंचाई सेमी (उसके dpi के साथ) या पिक्सेल में लिखें, और कम से कम व ज़्यादा से ज़्यादा फाइल साइज KB में। चुनें कि किनारे काटने हैं या पूरी फोटो सफेद किनारे के साथ रखनी है।" },
        { title: "साइज बदलें और डाउनलोड करें", body: "प्रीव्यू, उसका पिक्सेल और KB साइज देखें, फिर JPG डाउनलोड करें।" },
      ],
      notes: [
        "काम आपके ब्राउज़र में होता है और फोटो आपके डिवाइस पर ही रहती है।",
        "टूल ज़्यादा से ज़्यादा साइज के अंदर सबसे अच्छी JPG क्वालिटी चुनता है। अगर उस चौड़ाई और ऊंचाई पर KB सीमा नहीं बन सकती, तो वह बताता है और सबसे नज़दीकी फाइल देता है।",
        "हस्ताक्षर मोड हल्के कागज़ को सफेद और स्याही को गहरा करता है, ताकि छाया और धूसर कागज़ न दिखे।",
        "परीक्षा के तैयार साइज नहीं दिए गए हैं: सीमाएं हर परीक्षा और साल में अलग होती हैं, इसलिए अपनी सूचना में छपे नंबर इस्तेमाल करें।",
      ],
      faqs: [
        { q: "SSC, UPSC या रेलवे फॉर्म को कौन-सा साइज चाहिए?", a: "हर भर्ती सूचना फोटो और हस्ताक्षर का अपना साइज और KB सीमा छापती है, और ये परीक्षा व साल के साथ बदलती हैं। अपनी सूचना के नंबर लिखें।" },
        { q: "सूचना में साइज सेमी में है। कौन-सा dpi लूं?", a: "सूचना में लिखा dpi लें। अगर कोई न लिखा हो, तो 200 dpi आम है; टूल नतीजा पिक्सेल में भी दिखाता है ताकि आप मिला सकें।" },
        { q: "मेरी फाइल न्यूनतम KB से छोटी क्यों है?", a: "सादी फोटो बहुत छोटी बनती है। ऐसे में टूल पहले से पूरी क्वालिटी लेता है; देखें कि फॉर्म को सच में न्यूनतम साइज चाहिए, या अनुमति हो तो बड़ी चौड़ाई और ऊंचाई लें।" },
        { q: "क्या मेरी फोटो अपलोड होती है?", a: "नहीं। साइज आपके ब्राउज़र में बदलता है और फोटो आपके डिवाइस पर ही रहती है।" },
      ],
    },
  },
  "pdf-to-jpg": {
    guides:["compress-scanned-hindi-pdf-without-blur", "merge-multiple-hindi-pdf-files-online"],
    en: {
      heading: "How to convert a PDF to JPG",
      steps: [
        { title: "Open the PDF", body: "Select a Hindi or English PDF, or a scan." },
        { title: "Choose format, quality and pages", body: "JPG gives smaller files, PNG the sharpest text. 150 dpi suits screens and WhatsApp, 300 dpi suits printing. Convert all pages or only the ones you name." },
        { title: "Download", body: "One page downloads as an image; several download as a ZIP with one image per page, numbered in page order." },
      ],
      notes: [
        LOCAL_EN,
        "Pages are drawn exactly as the PDF shows them, so Hindi matras and conjuncts stay as they are. Text in the images is a picture and cannot be selected.",
        "Up to 300 pages at a time; choose pages to convert a longer file in parts.",
      ],
      faqs: [
        { q: "Which quality should I pick?", a: "Standard (150 dpi) for sharing on a phone or uploading to a portal, High (300 dpi) for printing or for small text you need to zoom into." },
        { q: "JPG or PNG?", a: "JPG files are smaller. PNG keeps text edges perfectly sharp and is larger." },
        { q: "Is my PDF uploaded?", a: "No. The pages are drawn in your browser and the file stays on your device." },
      ],
    },
    hi: {
      heading: "पीडीएफ को JPG में कैसे बदलें",
      steps: [
        { title: "पीडीएफ खोलें", body: "हिंदी या अंग्रेज़ी पीडीएफ, या कोई स्कैन चुनें।" },
        { title: "फॉर्मेट, क्वालिटी और पेज चुनें", body: "JPG से फाइल छोटी बनती है, PNG से टेक्स्ट सबसे साफ। 150 dpi स्क्रीन और व्हाट्सऐप के लिए ठीक है, 300 dpi प्रिंट के लिए। सभी पेज बदलें या सिर्फ वे जो आप लिखें।" },
        { title: "डाउनलोड करें", body: "एक पेज एक फोटो के रूप में आता है; कई पेज एक ZIP में, हर पेज की एक फोटो, पेज के क्रम में नंबर के साथ।" },
      ],
      notes: [
        LOCAL_HI,
        "पेज ठीक वैसे बनते हैं जैसे पीडीएफ में दिखते हैं, इसलिए हिंदी की मात्राएं और संयुक्ताक्षर वैसे ही रहते हैं। फोटो में टेक्स्ट तस्वीर है, उसे चुना नहीं जा सकता।",
        "एक बार में 300 पेज तक; लंबी फाइल के लिए पेज चुनकर हिस्सों में बदलें।",
      ],
      faqs: [
        { q: "कौन-सी क्वालिटी चुनें?", a: "फोन पर भेजने या पोर्टल पर अपलोड के लिए सामान्य (150 dpi), प्रिंट या छोटे अक्षर ज़ूम करके पढ़ने के लिए हाई (300 dpi)।" },
        { q: "JPG या PNG?", a: "JPG फाइलें छोटी होती हैं। PNG में अक्षरों के किनारे पूरी तरह साफ रहते हैं और फाइल बड़ी होती है।" },
        { q: "क्या मेरी पीडीएफ अपलोड होती है?", a: "नहीं। पेज आपके ब्राउज़र में बनते हैं और फाइल आपके डिवाइस पर ही रहती है।" },
      ],
    },
  },
  "jpg-to-pdf": {
    guides: ["merge-multiple-hindi-pdf-files-online", "pdf-size-kam-kaise-kare-100kb-sarkari-form"],
    en: {
      heading: "How to convert JPG to PDF",
      steps: [
        { title: "Select your images", body: "Choose JPG, PNG or WebP images: photos of documents, scans or screenshots. Add more at any time." },
        { title: "Put them in order", body: "Each image becomes one page. Move images up or down, remove any you do not need, and pick A4 or the image's own size." },
        { title: "Download the PDF", body: "You get one new PDF with the pages in your order." },
      ],
      notes: [
        LOCAL_EN,
        "JPG and PNG images go into the PDF unchanged, with no loss of quality. WebP images and phone photos that were taken turned are re-encoded as high-quality JPG so they come out upright.",
        "On A4, each page turns to suit its image and photos are scaled down to fit inside a 10 mm margin, never enlarged.",
        "Up to 200 images in one PDF.",
      ],
      faqs: [
        { q: "Will my phone photo come out sideways?", a: "No. The turn the phone saved with the photo is applied, so the page shows it the way your gallery does." },
        { q: "Can I make the PDF smaller for a form?", a: "Make the PDF here, then use Compress PDF and check that the text is still readable." },
        { q: "Are my images uploaded?", a: "No. The PDF is made in your browser and your images stay on your device." },
      ],
    },
    hi: {
      heading: "JPG को पीडीएफ में कैसे बदलें",
      steps: [
        { title: "फोटो चुनें", body: "JPG, PNG या WebP फोटो चुनें: दस्तावेज़ों की फोटो, स्कैन या स्क्रीनशॉट। कभी भी और जोड़ सकते हैं।" },
        { title: "क्रम लगाएं", body: "हर फोटो एक पेज बनती है। फोटो ऊपर-नीचे करें, ज़रूरत न हो तो हटाएं, और A4 या फोटो के बराबर साइज चुनें।" },
        { title: "पीडीएफ डाउनलोड करें", body: "आपको आपके क्रम में पेजों वाली एक नई पीडीएफ मिलती है।" },
      ],
      notes: [
        LOCAL_HI,
        "JPG और PNG फोटो बिना बदले पीडीएफ में जाती हैं, क्वालिटी कम नहीं होती। WebP फोटो और घुमाकर ली गई फोन फोटो अच्छी क्वालिटी के JPG में दोबारा बनती हैं ताकि सीधी दिखें।",
        "A4 पर हर पेज अपनी फोटो के हिसाब से घूमता है और फोटो 10 mm किनारे के अंदर आने तक छोटी होती है, कभी बड़ी नहीं।",
        "एक पीडीएफ में 200 फोटो तक।",
      ],
      faqs: [
        { q: "क्या फोन की फोटो टेढ़ी आएगी?", a: "नहीं। फोन ने फोटो के साथ जो घुमाव सेव किया है वह लगाया जाता है, इसलिए पेज पर फोटो वैसी ही दिखती है जैसी गैलरी में।" },
        { q: "क्या फॉर्म के लिए पीडीएफ छोटी कर सकते हैं?", a: "यहाँ पीडीएफ बनाएं, फिर साइज कम करने वाले टूल से छोटी करें और देखें कि टेक्स्ट अब भी पढ़ा जा सके।" },
        { q: "क्या मेरी फोटो अपलोड होती हैं?", a: "नहीं। पीडीएफ आपके ब्राउज़र में बनती है और आपकी फोटो आपके डिवाइस पर ही रहती हैं।" },
      ],
    },
  },
  "unicode-to-krutidev": {
    guides:["mangal-to-kruti-dev-converter", "kruti-dev-to-unicode-hindi-pdf-editor"],
    en: {
      heading: "How to convert Unicode (Mangal) to KrutiDev",
      steps: [
        { title: "Pick the direction", body: "Choose Unicode → KrutiDev to get KrutiDev 010 key codes, or KrutiDev → Unicode to turn KrutiDev text back into Unicode Hindi." },
        { title: "Paste text or open a Word file", body: "Text converts as you type. A .docx file is converted whole: Hindi text changes font and English words, tables and layout stay as they are." },
        { title: "Copy or download", body: "Copy the result into a document set in Kruti Dev 010 (or Mangal for Unicode), or download the converted Word file." },
      ],
      notes: [
        "Conversion runs in your browser; your text and file stay on your device.",
        "KrutiDev output shows as English letters until it is set in the Kruti Dev 010 font, which you need on your computer.",
        "Characters KrutiDev has no key for are kept unchanged and listed, so you can fix them by hand.",
        "In KrutiDev → Unicode, a Word file converts only text set in KrutiDev or DevLys fonts. Chanakya and other old fonts are not converted.",
      ],
      faqs: [
        { q: "What is the difference between Mangal and KrutiDev?", a: "Mangal is a Unicode font: it stores real Hindi letters that work in search, email and every app. KrutiDev 010 draws Hindi on top of English key codes, so its text only reads as Hindi in that font. Some offices and typing tests still use KrutiDev." },
        { q: "Why does the KrutiDev result look like English letters?", a: "That is how KrutiDev text is stored, for example भारत is Hkkjr. Paste it into Word or another program and set the font to Kruti Dev 010 to see Hindi." },
        { q: "What happens to English words?", a: "In a Word file, English words are kept in their own font, so they still read as English. In the text box they are kept as typed, but a KrutiDev font would show them as Hindi letters, so keep them in another font." },
        { q: "Can I convert an old .doc file?", a: "Only .docx files can be converted. Open the .doc file in Word and save it as .docx first." },
        { q: "Can I convert a KrutiDev PDF?", a: "Yes, with KrutiDev PDF to Unicode, which turns a KrutiDev or DevLys PDF into a Word file with Unicode Hindi." },
      ],
    },
    hi: {
      heading: "यूनिकोड (मंगल) को कृतिदेव में कैसे बदलें",
      steps: [
        { title: "दिशा चुनें", body: "कृतिदेव 010 के कोड पाने के लिए यूनिकोड → कृतिदेव चुनें, या कृतिदेव टेक्स्ट को यूनिकोड हिंदी में बदलने के लिए कृतिदेव → यूनिकोड।" },
        { title: "टेक्स्ट पेस्ट करें या वर्ड फाइल खोलें", body: "टेक्स्ट टाइप करते ही बदलता है। .docx फाइल पूरी बदलती है: हिंदी टेक्स्ट का फॉन्ट बदलता है और अंग्रेज़ी शब्द, टेबल और लेआउट वैसे ही रहते हैं।" },
        { title: "कॉपी या डाउनलोड करें", body: "नतीजा कृतिदेव 010 (यूनिकोड के लिए मंगल) फॉन्ट वाले डॉक्यूमेंट में कॉपी करें, या बदली हुई वर्ड फाइल डाउनलोड करें।" },
      ],
      notes: [
        "बदलाव आपके ब्राउज़र में होता है; आपका टेक्स्ट और फाइल आपके डिवाइस पर ही रहते हैं।",
        "कृतिदेव नतीजा तब तक अंग्रेज़ी अक्षरों जैसा दिखता है जब तक उसे कृतिदेव 010 फॉन्ट में न रखें, जो आपके कंप्यूटर पर होना चाहिए।",
        "जिन अक्षरों की कृतिदेव में कोई कुंजी नहीं है, वे बिना बदले रखे जाते हैं और उनकी सूची दिखती है, ताकि आप उन्हें हाथ से ठीक कर सकें।",
        "कृतिदेव → यूनिकोड में वर्ड फाइल का सिर्फ कृतिदेव या देवलिस फॉन्ट वाला टेक्स्ट बदलता है। चाणक्य और दूसरे पुराने फॉन्ट नहीं बदलते।",
      ],
      faqs: [
        { q: "मंगल और कृतिदेव में क्या फर्क है?", a: "मंगल यूनिकोड फॉन्ट है: यह असली हिंदी अक्षर रखता है जो खोज, ईमेल और हर ऐप में चलते हैं। कृतिदेव 010 अंग्रेज़ी कुंजियों के कोड पर हिंदी दिखाता है, इसलिए उसका टेक्स्ट सिर्फ उसी फॉन्ट में हिंदी दिखता है। कुछ दफ्तर और टाइपिंग टेस्ट अब भी कृतिदेव इस्तेमाल करते हैं।" },
        { q: "कृतिदेव नतीजा अंग्रेज़ी अक्षरों जैसा क्यों दिखता है?", a: "कृतिदेव टेक्स्ट ऐसे ही रखा जाता है, जैसे भारत को Hkkjr। इसे वर्ड या किसी दूसरे प्रोग्राम में पेस्ट करके फॉन्ट कृतिदेव 010 करें, तो हिंदी दिखेगी।" },
        { q: "अंग्रेज़ी शब्दों का क्या होता है?", a: "वर्ड फाइल में अंग्रेज़ी शब्द अपने फॉन्ट में रहते हैं, इसलिए अंग्रेज़ी ही पढ़े जाते हैं। टेक्स्ट बॉक्स में वे वैसे ही रहते हैं, पर कृतिदेव फॉन्ट उन्हें हिंदी अक्षरों जैसा दिखाएगा, इसलिए उन्हें दूसरे फॉन्ट में रखें।" },
        { q: "क्या पुरानी .doc फाइल बदल सकते हैं?", a: "सिर्फ .docx फाइलें बदलती हैं। .doc फाइल को वर्ड में खोलकर पहले .docx के रूप में सेव करें।" },
        { q: "क्या कृतिदेव पीडीएफ बदल सकते हैं?", a: "हाँ, कृतिदेव पीडीएफ से यूनिकोड टूल से, जो कृतिदेव या देवलिस पीडीएफ को यूनिकोड हिंदी वाली वर्ड फाइल में बदलता है।" },
      ],
    },
  },
};

/** Guide copy for one tool in one UI language. */
export function toolGuide(id: ToolId, language: Language): ToolGuideCopy {
  return TOOL_GUIDES[id][language];
}
