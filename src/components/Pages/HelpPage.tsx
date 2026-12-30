// Settings › Help, and Settings › Language.
import { groupsOn } from "../../utils/groupsOn";
import { useState } from "react";
import { Icon } from "../Icon";
import { Heading, ToggleRow } from "./SettingsSections";
import { languages, setLanguage, t } from "../../i18n";
import { setPrefs, usePrefs } from "../../utils/prefs";
import { speechSupported } from "../../utils/speech";

type Answer = { q: [string, string]; a: [string, string]; words: string };
// Each entry is in English and Telugu.
const answers: Answer[] = [
  { q: ["How do I find someone?", "ఎవరినైనా ఎలా వెతకాలి?"], a: ["Tap Search at the bottom and type a name or @username. Tap Connect on their card. When they accept, Connect turns into Message.", "కింద ఉన్న వెతకండి నొక్కి పేరు లేదా @username టైప్ చేయండి. వారి కార్డుపై కనెక్ట్ నొక్కండి. వారు ఒప్పుకోగానే అది మెసేజ్‌గా మారుతుంది."], words: "search people connect friend add" },
  { q: ["How do I add someone with a QR code?", "QR కోడ్‌తో ఎవరినైనా ఎలా జోడించాలి?"], a: ["Settings › the QR button at the top shows your code. To scan someone else's, tap Scan there and point the camera at their code.", "సెట్టింగ్‌లు › పైన ఉన్న QR బటన్ మీ కోడ్ చూపిస్తుంది. వేరొకరిది స్కాన్ చేయడానికి అక్కడ స్కాన్ నొక్కి కెమెరాను వారి కోడ్ వైపు చూపండి."], words: "qr scan code add" },
  { q: ["Who can see my last seen, photo, birthday and phone number?", "నా చివరిసారి, ఫోటో, పుట్టినరోజు, ఫోన్ నంబర్ ఎవరు చూడగలరు?"], a: ["Settings › Privacy and security. Choose Everybody, My contacts or Nobody for each, and add people who always or never see it. The server checks these rules for every request.", "సెట్టింగ్‌లు › గోప్యత మరియు భద్రత. ప్రతిదానికీ అందరూ, నా కాంటాక్ట్‌లు లేదా ఎవరూ కాదు ఎంచుకోండి; ఎప్పుడూ చూడగల లేదా ఎప్పుడూ చూడలేని వ్యక్తులను జోడించండి. ప్రతి అభ్యర్థనకు సర్వర్ ఈ నియమాలను తనిఖీ చేస్తుంది."], words: "privacy last seen birthday phone photo who" },
  { q: ["How do I turn on two-step sign-in?", "రెండు-దశల సైన్ ఇన్ ఎలా ఆన్ చేయాలి?"], a: ["Settings › Privacy and security › Two-step sign-in. Scan the code with an authenticator app, type the six digits, and save your backup codes somewhere safe.", "సెట్టింగ్‌లు › గోప్యత మరియు భద్రత › రెండు-దశల సైన్ ఇన్. authenticator యాప్‌తో కోడ్ స్కాన్ చేసి, ఆరు అంకెలు టైప్ చేసి, బ్యాకప్ కోడ్‌లను సురక్షితంగా దాచుకోండి."], words: "two step 2fa code authenticator security otp" },
  { q: ["Can I use my fingerprint instead of the code on a new phone?", "కొత్త ఫోన్‌లో కోడ్ బదులు వేలిముద్ర వాడవచ్చా?"], a: ["Yes. On the phone where you are signed in: Settings › Privacy and security › Two-step sign-in › Add this device. On a new phone with the same Google or Apple account INChat then asks for your finger or face after the password. Without it, the code works as before.", "అవును. మీరు సైన్ ఇన్ అయి ఉన్న ఫోన్‌లో: సెట్టింగ్‌లు › గోప్యత మరియు భద్రత › రెండు-దశల సైన్ ఇన్ › ఈ పరికరాన్ని చేర్చండి. తర్వాత అదే Google లేదా Apple ఖాతా ఉన్న కొత్త ఫోన్‌లో పాస్‌వర్డ్ తర్వాత వేలిముద్ర లేదా ముఖం అడుగుతుంది. అది లేకపోతే కోడ్ మునుపటిలాగే పనిచేస్తుంది."], words: "fingerprint face passkey biometric code otp new phone" },
  { q: ["Someone I do not know signed in to my account. What now?", "నాకు తెలియని ఎవరో నా ఖాతాలో సైన్ ఇన్ అయ్యారు. ఇప్పుడేం చేయాలి?"], a: ["Settings › Devices. Tap the device and choose Sign out, or Sign out all other devices. Then change your password in My account.", "సెట్టింగ్‌లు › పరికరాలు. ఆ పరికరాన్ని నొక్కి సైన్ అవుట్ ఎంచుకోండి, లేదా ఇతర పరికరాలన్నీ సైన్ అవుట్ చేయండి. తర్వాత నా ఖాతాలో పాస్‌వర్డ్ మార్చండి."], words: "device hacked stranger sign out session" },
  { q: ["How do I use two accounts?", "రెండు ఖాతాలు ఎలా వాడాలి?"], a: ["Settings › Add account, and sign in with the other one. Both stay on this device. Tap the other account in Settings to switch.", "సెట్టింగ్‌లు › ఖాతా జోడించండి, మరొక ఖాతాతో సైన్ ఇన్ చేయండి. రెండూ ఈ పరికరంలో ఉంటాయి. మారడానికి సెట్టింగ్‌లలో మరొక ఖాతాను నొక్కండి."], words: "two accounts switch add" },
  { q: ["My calls use too much data.", "నా కాల్స్ ఎక్కువ డేటా వాడుతున్నాయి."], a: ["Settings › Close friends and lists › Use less data: choose On mobile data or Always. Video gets smaller and both sides send less.", "సెట్టింగ్‌లు › సన్నిహిత మిత్రులు మరియు జాబితాలు › తక్కువ డేటా: మొబైల్ డేటాలో లేదా ఎల్లప్పుడూ ఎంచుకోండి. వీడియో చిన్నదవుతుంది, ఇద్దరూ తక్కువ పంపుతారు."], words: "data calls mobile video" },
  { q: ["My laptop rings for every call.", "ప్రతి కాల్‌కు నా ల్యాప్‌టాప్ మోగుతోంది."], a: ["Settings › Devices › tap the laptop › switch off Ring for calls. Your other devices still ring.", "సెట్టింగ్‌లు › పరికరాలు › ల్యాప్‌టాప్ నొక్కండి › కాల్స్‌కు రింగ్ ఆపండి. మిగతా పరికరాలు మోగుతూనే ఉంటాయి."], words: "ring calls device laptop computer" },
  ...(groupsOn ? [{ q: ["How do I make someone an admin of a group?", "గ్రూప్‌లో ఒకరిని అడ్మిన్ ఎలా చేయాలి?"], a: ["Open the group › menu › Group info and tap the person. Turn Admin on and choose what they may do; there can be any number of admins. What members may do, in the same place, decides who writes, sends photos and adds people. Only the owner makes admins.", "గ్రూప్ తెరిచి › మెనూ › గ్రూప్ వివరాలు, ఆ వ్యక్తి పేరు నొక్కండి. అడ్మిన్ ఆన్ చేసి వారి హక్కులు ఎంచుకోండి; ఎంతమందినైనా అడ్మిన్ చేయవచ్చు. ఎవరు రాయాలి, ఫోటోలు పంపాలి, వ్యక్తులను చేర్చాలి అన్నది అక్కడే “సభ్యులు ఏమి చేయవచ్చు”లో ఉంటుంది. ఓనర్ మాత్రమే అడ్మిన్‌లను చేయగలరు."], words: "group admin owner rights restrict permission members" }] as Answer[] : []),
  { q: ["What does the lock at the top of a chat mean?", "చాట్ పైన ఉన్న తాళం అంటే ఏమిటి?"], a: ["A closed lock: only the people in the chat can open what is sent; INChat cannot. An open lock: not encrypted yet, or somebody turned it off. Tap the lock to compare the security code, or to turn encryption off or on for that chat.", "మూసిన తాళం: పంపినవి చాట్‌లోని వారు మాత్రమే తెరవగలరు; INChat తెరవలేదు. తెరిచిన తాళం: ఇంకా ఎన్‌క్రిప్ట్ కాలేదు, లేదా ఎవరో ఆపారు. సెక్యూరిటీ కోడ్ సరిచూడటానికి, లేదా ఆ చాట్‌కు ఎన్‌క్రిప్షన్ ఆపడానికి, ఆన్ చేయడానికి తాళాన్ని నొక్కండి."], words: "lock encryption encrypted secure private code open closed" },
  { q: ["How do I put chats into folders?", "చాట్‌లను ఫోల్డర్‌లలో ఎలా పెట్టాలి?"], a: ["In Chats, tap the menu at the top › Chat folders, or + after the folder tabs. Name the folder and tick its chats. Holding a chat also has Add to folder.", "చాట్స్ పేజీలో పైన ఉన్న మెనూ › చాట్ ఫోల్డర్‌లు నొక్కండి, లేదా ఫోల్డర్ ట్యాబ్‌ల చివరన ఉన్న + నొక్కండి. ఫోల్డర్‌కు పేరు పెట్టి అందులోని చాట్‌లను ఎంచుకోండి. చాట్‌ను నొక్కి పట్టుకున్నా ఫోల్డర్‌కు జోడించవచ్చు."], words: "folder folders tab tabs group chats" },
  { q: ["Where did the text I was typing go?", "నేను టైప్ చేస్తున్న రాత ఎక్కడికి పోయింది?"], a: ["Each chat keeps its own draft. The chat list shows it in red as Draft. Open the chat to go on with it, or clear the box to delete it.", "ప్రతి చాట్ తన డ్రాఫ్ట్ తానే ఉంచుకుంటుంది. చాట్ జాబితాలో అది ఎరుపు రంగులో డ్రాఫ్ట్ అని కనిపిస్తుంది. కొనసాగించడానికి ఆ చాట్ తెరవండి; తొలగించడానికి బాక్స్‌లోని రాతను చెరిపేయండి."], words: "draft typed unsent lost text" },
  { q: ["How do I share a photo from another app?", "వేరే యాప్ నుండి ఫోటో ఎలా పంచుకోవాలి?"], a: ["Install INChat first: in Chrome, menu › Add to Home screen. Then INChat appears in the Share menu of other apps; choose the chat to send to.", "ముందుగా INChat ఇన్‌స్టాల్ చేయండి: Chrome‌లో మెనూ › Add to Home screen. తర్వాత వేరే యాప్‌ల Share మెనూలో INChat కనిపిస్తుంది; పంపాల్సిన చాట్ ఎంచుకోండి."], words: "share install other app photo" },
  { q: ["I get no notifications.", "నాకు నోటిఫికేషన్లు రావడం లేదు."], a: ["Settings › Notifications › turn them on and allow them when the browser asks. On iPhone, add INChat to the Home Screen first. Sleep mode and paused notifications also keep them quiet.", "సెట్టింగ్‌లు › నోటిఫికేషన్లు › ఆన్ చేసి, బ్రౌజర్ అడిగినప్పుడు అనుమతించండి. iPhone‌లో ముందుగా INChat‌ను Home Screen‌కు జోడించండి. స్లీప్ మోడ్, ఆపిన నోటిఫికేషన్లు కూడా వాటిని ఆపుతాయి."], words: "notifications push alerts sound" },
  { q: ["Can a voice message be read as text?", "వాయిస్ మెసేజ్‌ను రాతగా చదవచ్చా?"], a: ["Yes, when it was recorded with Voice to text on (Settings › Language). Tap Show text under the voice message. It works in Chrome and Edge.", "అవును, వాయిస్ నుండి రాత ఆన్‌లో ఉండగా రికార్డ్ చేసి ఉంటే (సెట్టింగ్‌లు › భాష). వాయిస్ మెసేజ్ కింద రాత చూపించు నొక్కండి. ఇది Chrome, Edge‌లో పనిచేస్తుంది."], words: "voice text transcript speech" },
  { q: ["How do I change the skin tone of an emoji?", "ఎమోజీ చర్మ ఛాయను ఎలా మార్చాలి?"], a: ["Open the emoji panel and hold a hand or a person. On a computer, right-click it. Choose one of the six tones; INChat remembers it for that emoji.", "ఎమోజీ ప్యానెల్ తెరిచి చేతి లేదా మనిషి ఎమోజీని నొక్కి పట్టుకోండి. కంప్యూటర్‌లో రైట్-క్లిక్ చేయండి. ఆరు ఛాయల్లో ఒకటి ఎంచుకోండి; ఆ ఎమోజీకి INChat దాన్ని గుర్తుపెట్టుకుంటుంది."], words: "emoji skin tone colour color hand thumb hold" },
  { q: ["The tips on my profile are gone. How do I get them back?", "నా ప్రొఫైల్‌లోని సూచనలు పోయాయి. తిరిగి ఎలా తెచ్చుకోవాలి?"], a: ["Settings › My account › turn on Show setup tips. The cards you closed with the cross come back.", "సెట్టింగ్‌లు › నా ఖాతా › సెటప్ సూచనలు చూపించు ఆన్ చేయండి. క్రాస్‌తో మూసిన కార్డులు తిరిగి వస్తాయి."], words: "profile complete cards setup tips hidden close cross" },
  { q: ["How do I delete my account?", "నా ఖాతాను ఎలా తొలగించాలి?"], a: ["Settings › My account › Delete my account, then type your email to confirm. Your chats, posts and files are removed for good.", "సెట్టింగ్‌లు › నా ఖాతా › నా ఖాతా తొలగించండి, నిర్ధారించడానికి మీ ఈమెయిల్ టైప్ చేయండి. మీ చాట్‌లు, పోస్ట్‌లు, ఫైళ్లు శాశ్వతంగా పోతాయి."], words: "delete account remove" },
];

export function HelpSettings() {
  const { language } = usePrefs();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const side = language === "te" ? 1 : 0;
  const needle = query.trim().toLowerCase();
  const shown = answers.map((item, index) => ({ item, index })).filter(({ item }) => !needle || `${item.q.join(" ")} ${item.a.join(" ")} ${item.words}`.toLowerCase().includes(needle));
  const details = `INChat ${import.meta.env.VITE_APP_VERSION} · ${navigator.userAgent} · ${window.innerWidth}×${window.innerHeight} · ${navigator.language}`;
  return <>
    <label className="search-box help-search"><Icon name="search" size={18} /><input type="search" value={query} placeholder={t("Search help")} aria-label={t("Search help")} onChange={(event) => setQuery(event.target.value)} /></label>
    <Heading>{t("Questions and answers")}</Heading>
    <div className="help-list">
      {shown.map(({ item, index }) => <div className={`help-item${open === index ? " is-open" : ""}`} key={index}>
        <button type="button" aria-expanded={open === index} onClick={() => setOpen(open === index ? null : index)}><span>{item.q[side]}</span><Icon name="down" size={18} /></button>
        {open === index && <p>{item.a[side]}</p>}
      </div>)}
      {!shown.length && <p className="tg-empty">{t("Nothing matches that. Try other words.")}</p>}
    </div>
    <Heading>{t("Still stuck?")}</Heading>
    <button type="button" className="setting-row setting-row-action" onClick={() => void navigator.clipboard?.writeText(details).then(() => setCopied(true), () => setCopied(false))}>
      <span className="setting-icon"><Icon name="help" size={19} /></span>
      <span className="setting-copy"><strong>{t("Copy app details")}</strong><small>{copied ? t("Copied. Paste it in your message so the problem can be found faster.") : t("The details hold the version, the browser and the screen size. No messages, names or emails.")}</small></span>
    </button>
  </>;
}

export function LanguageSettings() {
  const prefs = usePrefs();
  return <>
    <p className="settings-hint">{t("The words of INChat. Messages stay in the language they were written in.")}</p>
    <div className="language-list" role="radiogroup" aria-label={t("Language")}>
      {languages.map((item) => <button type="button" role="radio" aria-checked={prefs.language === item.id} key={item.id} className="setting-row setting-row-action" onClick={() => setLanguage(item.id)}>
        <span className="setting-copy"><strong lang={item.id}>{item.name}</strong><small>{item.english}</small></span>
        {prefs.language === item.id && <Icon name="check" size={19} />}
      </button>)}
    </div>
    {prefs.language === "te" && <p className="settings-hint">{t("Some screens are still in English and are being translated.")}</p>}
    <Heading>{t("Voice to text")}</Heading>
    <ToggleRow icon="mic" title={t("Write down voice messages")} description={speechSupported() ? t("While you record, your words are written down and sent with the voice message.") : t("This browser cannot write down speech. Chrome and Edge can.")} checked={prefs.voiceText && speechSupported()} onClick={() => speechSupported() && setPrefs({ voiceText: !prefs.voiceText })} />
  </>;
}
