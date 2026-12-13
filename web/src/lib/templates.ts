import type { Question, Text } from './types'

// Starting points for the people we build for: health departments, ASHA programmes, NGOs and researchers.
// Each is modelled on a real instrument, kept short enough to ask in a doorway, and written in English and
// Hindi. Aliases are the words respondents actually say, so answers match without a model too.

export type Template = {
  id: string
  title: Text
  forWho: string
  basis: string // what it follows, shown on the card
  questions: Question[]
}

const c = (code: string, en: string, hi: string, aliases: string[] = []) => ({ code, label: { en, hi }, aliases })
const q = (id: string, type: Question['type'], en: string, hi: string, extra: Partial<Question> = {}): Question => ({
  id,
  type,
  label: { en, hi },
  required: true,
  ...extra,
})

export const TEMPLATES: Template[] = [
  {
    id: 'household_amenities',
    title: { en: 'Household amenities', hi: 'घरेलू सुविधाएँ' },
    forWho: 'Health departments · NGOs',
    basis: 'Follows the NFHS-5 household questionnaire',
    questions: [
      q('respondent_name', 'text', "Respondent's name", 'उत्तरदाता का नाम'),
      q('household_size', 'int', 'How many people usually live in this household?', 'इस घर में आम तौर पर कितने लोग रहते हैं?', { min: 1, max: 40 }),
      q('drinking_water', 'choice', 'What is the main source of drinking water?', 'पीने के पानी का मुख्य स्रोत क्या है?', {
        choices: [
          c('piped_dwelling', 'Piped into the home', 'घर में नल', ['ghar mein nal', 'nal']),
          c('public_tap', 'Public tap / standpipe', 'सार्वजनिक नल', ['sarkari nal', 'public nal']),
          c('tubewell', 'Tubewell / handpump', 'ट्यूबवेल / हैंडपंप', ['handpump', 'hand pump', 'borewell', 'boring']),
          c('protected_well', 'Protected well', 'ढका हुआ कुआँ', ['pakka kuan']),
          c('unprotected', 'Unprotected well / spring', 'खुला कुआँ / झरना', ['kuan', 'kachcha kuan']),
          c('tanker', 'Tanker truck', 'टैंकर', ['tanker']),
          c('surface', 'River / pond / canal', 'नदी / तालाब / नहर', ['nadi', 'talab', 'nahar']),
          c('bottled', 'Bottled water', 'बोतल / जार का पानी', ['bottle', 'jar', 'RO']),
        ],
      }),
      q('toilet', 'choice', 'What kind of toilet do members of the household use?', 'घर के लोग किस तरह का शौचालय इस्तेमाल करते हैं?', {
        choices: [
          c('own_flush', 'Own flush / pour-flush toilet', 'अपना फ्लश शौचालय', ['apna toilet', 'flush']),
          c('own_pit', 'Own pit latrine', 'अपना गड्ढे वाला शौचालय', ['pit', 'gaddha']),
          c('shared', 'Shared with other households', 'दूसरे घरों के साथ साझा', ['sanjha', 'community', 'public toilet']),
          c('none', 'No facility / open field', 'कोई सुविधा नहीं / खुले में', ['khule mein', 'bahar', 'khet']),
        ],
      }),
      q('cooking_fuel', 'choice', 'What is the main fuel used for cooking?', 'खाना पकाने के लिए मुख्य ईंधन क्या है?', {
        choices: [
          c('lpg', 'LPG / cooking gas', 'एलपीजी / गैस', ['gas', 'cylinder', 'ujjwala']),
          c('electricity', 'Electricity', 'बिजली', ['induction', 'bijli']),
          c('biogas', 'Biogas', 'बायोगैस', ['gobar gas']),
          c('wood', 'Wood', 'लकड़ी', ['lakdi', 'firewood']),
          c('dung', 'Dung cakes', 'उपले / कंडे', ['uple', 'kande', 'gobar']),
          c('kerosene', 'Kerosene', 'मिट्टी का तेल', ['mitti ka tel']),
          c('other', 'Other', 'अन्य'),
        ],
      }),
      q('electricity', 'yes_no', 'Does this household have electricity?', 'क्या इस घर में बिजली है?'),
      q('health_insurance', 'yes_no', 'Is any household member covered by a health insurance scheme (such as Ayushman Bharat)?', 'क्या घर का कोई सदस्य किसी स्वास्थ्य बीमा योजना (जैसे आयुष्मान भारत) में शामिल है?'),
      q('notes', 'long_text', 'Anything else the respondent wants to add', 'उत्तरदाता कुछ और बताना चाहें', { required: false }),
    ],
  },
  {
    id: 'asha_newborn_visit',
    title: { en: 'ASHA newborn home visit', hi: 'आशा नवजात गृह भ्रमण' },
    forWho: 'ASHA & anganwadi programmes',
    basis: 'Follows the HBNC home-visit checklist (MoHFW)',
    questions: [
      q('mother_name', 'text', "Mother's name", 'माँ का नाम'),
      q('visit_day', 'choice', 'Which home visit is this?', 'यह कौन सा गृह भ्रमण है?', {
        choices: [
          c('day_1', 'Day of birth (home delivery)', 'जन्म का दिन (घर पर प्रसव)'),
          c('day_3', 'Day 3', 'तीसरा दिन', ['teesra din']),
          c('day_7', 'Day 7', 'सातवाँ दिन', ['saatvan din']),
          c('day_14', 'Day 14', '14वाँ दिन'),
          c('day_21', 'Day 21', '21वाँ दिन'),
          c('day_28', 'Day 28', '28वाँ दिन'),
          c('day_42', 'Day 42', '42वाँ दिन'),
        ],
      }),
      q('exclusive_breastfeeding', 'yes_no', 'Is the baby being given only breast milk (no water, honey or other milk)?', 'क्या बच्चे को सिर्फ माँ का दूध दिया जा रहा है (पानी, शहद या दूसरा दूध नहीं)?'),
      q('baby_danger_signs', 'multi_choice', 'Does the baby have any of these danger signs?', 'क्या बच्चे में इनमें से कोई खतरे का लक्षण है?', {
        choices: [
          c('not_feeding', 'Not feeding well', 'ठीक से दूध नहीं पी रहा', ['doodh nahi peeta']),
          c('fast_breathing', 'Fast or difficult breathing', 'तेज़ या मुश्किल से साँस', ['saans tez']),
          c('fever_or_cold', 'Fever or body too cold', 'बुखार या शरीर ठंडा', ['bukhar', 'thanda']),
          c('jaundice', 'Yellow skin or eyes', 'त्वचा या आँखें पीली', ['peeliya', 'jaundice']),
          c('lethargic', 'Very sleepy / not moving', 'बहुत सुस्त / हिल नहीं रहा', ['sust']),
          c('convulsions', 'Fits / convulsions', 'दौरे / झटके', ['daure']),
          c('none', 'None', 'कोई नहीं', ['kuch nahi', 'theek hai']),
        ],
      }),
      q('mother_danger_signs', 'multi_choice', 'Does the mother have any of these problems?', 'क्या माँ को इनमें से कोई परेशानी है?', {
        choices: [
          c('bleeding', 'Heavy bleeding', 'ज़्यादा खून बहना', ['khoon']),
          c('fever', 'Fever', 'बुखार', ['bukhar']),
          c('foul_discharge', 'Foul-smelling discharge', 'बदबूदार स्राव'),
          c('breast_pain', 'Painful or cracked breasts', 'स्तन में दर्द या दरार'),
          c('none', 'None', 'कोई नहीं', ['kuch nahi']),
        ],
      }),
      q('baby_weight_kg', 'number', "Baby's weight (kg), if weighed", 'बच्चे का वज़न (किलो), अगर तौला गया', { required: false, min: 0.5, max: 8 }),
      q('referred', 'yes_no', 'Were the baby or mother referred to a health facility?', 'क्या बच्चे या माँ को स्वास्थ्य केंद्र भेजा गया?'),
      q('advice_notes', 'long_text', 'Advice given and anything to follow up', 'दी गई सलाह और आगे क्या देखना है', { required: false }),
    ],
  },
  {
    id: 'ration_pds_check',
    title: { en: 'Ration (PDS) entitlement check', hi: 'राशन (पीडीएस) हक़ जाँच' },
    forWho: 'NGOs · social audits',
    basis: 'Compares entitled vs. received grain, as NFSA studies do',
    questions: [
      q('respondent_name', 'text', "Card holder's name", 'राशन कार्ड धारक का नाम'),
      q('card_type', 'choice', 'What type of ration card does the household have?', 'घर के पास कौन सा राशन कार्ड है?', {
        choices: [
          c('aay', 'Antyodaya (AAY)', 'अंत्योदय (AAY)', ['antyodaya', 'peela card', 'AAY']),
          c('phh', 'Priority household (PHH)', 'प्राथमिक परिवार (PHH)', ['priority', 'gulabi card', 'BPL']),
          c('other', 'Other card', 'अन्य कार्ड', ['APL']),
          c('none', 'No card', 'कोई कार्ड नहीं', ['card nahi']),
        ],
      }),
      q('members_on_card', 'int', 'How many members are on the card?', 'कार्ड पर कितने सदस्यों के नाम हैं?', { min: 1, max: 30 }),
      q('grain_received_kg', 'number', 'How many kg of grain did you get last month?', 'पिछले महीने कितने किलो अनाज मिला?', { min: 0, max: 200 }),
      q('price_paid_rs', 'number', 'How much did you pay for it (₹)?', 'उसके लिए कितने रुपये दिए?', { min: 0, max: 5000, required: false }),
      q('last_collected', 'date', 'When did you last collect your ration?', 'आखिरी बार राशन कब लिया?'),
      q('fingerprint_failed', 'yes_no', 'Has fingerprint (biometric) verification ever failed at the shop?', 'क्या दुकान पर कभी अंगूठे (बायोमेट्रिक) की पहचान नहीं हुई?'),
      q('got_receipt', 'yes_no', 'Did you get a receipt?', 'क्या पर्ची मिली?', { required: false }),
      q('complaints', 'long_text', 'Any problems with the ration shop?', 'राशन की दुकान से कोई शिकायत?', { required: false }),
    ],
  },
  {
    // MCP card: nhm.gov.in/New_Updates_2018/NHM_Components/Immunization/Guildelines_for_immunization/MCP_Card_English_version.pdf
    id: 'anc_checkup',
    title: { en: 'Pregnancy check-up (ANC)', hi: 'गर्भावस्था जाँच (ANC)' },
    forWho: 'ASHA · ANM · health departments',
    basis: 'Follows the pregnancy record of the MCP card (MoHFW–MWCD)',
    questions: [
      q('mother_name', 'text', "Pregnant woman's name", 'गर्भवती महिला का नाम'),
      q('months_pregnant', 'int', 'How many months pregnant is she?', 'वह कितने महीने से गर्भवती है?', { min: 1, max: 10 }),
      q('anc_visits', 'int', 'How many check-ups has she had in this pregnancy?', 'इस गर्भावस्था में कितनी बार जाँच हुई है?', { min: 0, max: 12 }),
      q('td_injection', 'yes_no', 'Has she had the Td (tetanus) injection?', 'क्या टीडी (टिटनेस) का टीका लगा है?'),
      q('ifa_tablets', 'yes_no', 'Is she taking iron (IFA) tablets every day?', 'क्या वह रोज़ आयरन (आईएफए) की गोली ले रही है?'),
      q('hb_level', 'number', 'Last haemoglobin (Hb) reading, g/dL', 'पिछली हीमोग्लोबिन (Hb) जाँच, g/dL', { required: false, min: 3, max: 20 }),
      q('danger_signs', 'multi_choice', 'Does she have any of these danger signs?', 'क्या इनमें से कोई खतरे का लक्षण है?', {
        choices: [
          c('bleeding', 'Bleeding', 'खून बहना', ['khoon', 'bleeding']),
          c('headache_vision', 'Severe headache or blurred vision', 'तेज़ सिरदर्द या धुंधला दिखना', ['sir dard', 'dhundhla']),
          c('swelling', 'Swelling of face or hands', 'चेहरे या हाथों पर सूजन', ['sujan']),
          c('fever', 'High fever', 'तेज़ बुखार', ['bukhar']),
          c('fits', 'Fits / convulsions', 'दौरे / झटके', ['daure']),
          c('water_broke', 'Water broke without labour pain', 'बिना दर्द के पानी गिरना', ['paani gira']),
          c('none', 'None', 'कोई नहीं', ['kuch nahi', 'theek hai']),
        ],
      }),
      q('pmmvy_registered', 'yes_no', 'Is she registered for PMMVY / JSY benefits?', 'क्या पीएमएमवीवाई / जेएसवाई लाभ के लिए पंजीकरण हुआ है?'),
      q('delivery_place', 'choice', 'Where does she plan to deliver?', 'प्रसव कहाँ कराने की योजना है?', {
        choices: [
          c('govt_hospital', 'Government hospital', 'सरकारी अस्पताल', ['sarkari aspatal', 'district hospital']),
          c('phc_chc', 'PHC / CHC', 'पीएचसी / सीएचसी', ['PHC', 'CHC', 'swasthya kendra']),
          c('private', 'Private hospital', 'प्राइवेट अस्पताल', ['private', 'nursing home']),
          c('home', 'At home', 'घर पर', ['ghar']),
          c('not_decided', 'Not decided', 'तय नहीं', ['pata nahi']),
        ],
      }),
    ],
  },
  {
    // Monthly growth monitoring (height and weight, 0-6 years) and take-home ration, as recorded in Poshan Tracker.
    id: 'anganwadi_growth',
    title: { en: 'Anganwadi child growth check', hi: 'आंगनवाड़ी बाल वृद्धि जाँच' },
    forWho: 'Anganwadi workers · ICDS',
    basis: 'Follows monthly growth monitoring in Poshan Tracker (MWCD)',
    questions: [
      q('child_name', 'text', "Child's name", 'बच्चे का नाम'),
      q('age_months', 'int', 'How old is the child, in months?', 'बच्चे की उम्र कितने महीने है?', { min: 0, max: 72 }),
      q('sex', 'choice', "Child's sex", 'बच्चे का लिंग', { choices: [c('girl', 'Girl', 'लड़की', ['beti', 'ladki']), c('boy', 'Boy', 'लड़का', ['beta', 'ladka'])] }),
      q('weight_kg', 'number', 'Weight today (kg)', 'आज का वज़न (किलो)', { min: 1, max: 30 }),
      q('height_cm', 'number', 'Height / length today (cm)', 'आज की लंबाई (सेमी)', { min: 40, max: 130 }),
      q('thr_received', 'yes_no', 'Did the child get take-home ration this month?', 'क्या इस महीने बच्चे को टेक-होम राशन मिला?'),
      q('vaccines_up_to_date', 'yes_no', 'Are the vaccinations on the card up to date?', 'क्या कार्ड के हिसाब से सारे टीके लगे हैं?'),
      q('recent_illness', 'multi_choice', 'Was the child ill in the last two weeks?', 'क्या पिछले दो हफ़्तों में बच्चा बीमार हुआ?', {
        choices: [
          c('diarrhoea', 'Diarrhoea', 'दस्त', ['dast', 'loose motion']),
          c('fever', 'Fever', 'बुखार', ['bukhar']),
          c('cough', 'Cough or fast breathing', 'खाँसी या तेज़ साँस', ['khansi']),
          c('none', 'Not ill', 'बीमार नहीं', ['theek tha', 'kuch nahi']),
        ],
      }),
    ],
  },
  {
    // JJM functionality assessment: a working tap (water in the last week), regular supply, 55 litres a person a day, quality.
    id: 'jjm_tap_water',
    title: { en: 'Household tap water check', hi: 'घरेलू नल जल जाँच' },
    forWho: 'Water & sanitation NGOs · panchayats',
    basis: 'Follows the Jal Jeevan Mission functionality assessment',
    questions: [
      q('respondent_name', 'text', "Respondent's name", 'उत्तरदाता का नाम'),
      q('has_tap', 'yes_no', 'Does the house have its own tap connection?', 'क्या घर में अपना नल कनेक्शन है?'),
      q('water_last_week', 'yes_no', 'Did water come from the tap in the last 7 days?', 'क्या पिछले 7 दिनों में नल से पानी आया?', { showIf: 'answers.has_tap == true' }),
      q('days_per_week', 'int', 'On how many days a week does water come?', 'हफ़्ते में कितने दिन पानी आता है?', { min: 0, max: 7, showIf: 'answers.has_tap == true' }),
      q('hours_per_day', 'number', 'For how many hours a day?', 'दिन में कितने घंटे?', { min: 0, max: 24, required: false, showIf: 'answers.has_tap == true' }),
      q('enough_water', 'yes_no', "Is it enough for the whole family's drinking, cooking and washing?", 'क्या पूरे परिवार के पीने, खाना बनाने और नहाने-धोने के लिए काफ़ी है?'),
      q('quality_problems', 'multi_choice', 'Any problem with the water?', 'पानी में कोई परेशानी?', {
        choices: [
          c('muddy', 'Muddy or coloured', 'गंदा या रंगीन', ['matmaila', 'ganda']),
          c('smell', 'Bad smell or taste', 'बदबू या खराब स्वाद', ['badbu']),
          c('salty', 'Salty or hard', 'खारा', ['khara']),
          c('illness', 'People fell ill after drinking it', 'पीकर लोग बीमार हुए', ['bimar']),
          c('none', 'No problem', 'कोई परेशानी नहीं', ['theek hai', 'kuch nahi']),
        ],
      }),
      q('complaint', 'long_text', 'Anything the panchayat or water committee should fix?', 'पंचायत या जल समिति को क्या ठीक करना चाहिए?', { required: false }),
    ],
  },
  {
    // MGNREGA social audit: job card with the worker, days worked, work within 15 days of asking, wages within 15 days.
    id: 'mgnrega_verification',
    title: { en: 'MGNREGA worker verification', hi: 'मनरेगा मज़दूर सत्यापन' },
    forWho: 'Social audit units · NGOs',
    basis: 'Follows MGNREGA social audit checks of job cards and wages',
    questions: [
      q('worker_name', 'text', "Worker's name", 'मज़दूर का नाम'),
      q('has_job_card', 'yes_no', 'Does the household have a job card?', 'क्या परिवार के पास जॉब कार्ड है?'),
      q('card_with_family', 'yes_no', 'Is the job card with the family (not with the mate or sarpanch)?', 'क्या जॉब कार्ड परिवार के पास है (मेट या सरपंच के पास नहीं)?', { showIf: 'answers.has_job_card == true' }),
      q('days_worked', 'int', 'How many days of work did the household get this year?', 'इस साल परिवार को कितने दिन काम मिला?', { min: 0, max: 365 }),
      q('work_denied', 'yes_no', 'Did you ask for work and not get it within 15 days?', 'क्या काम माँगने पर 15 दिन में काम नहीं मिला?'),
      q('wages_on_time', 'yes_no', 'Were wages paid within 15 days of the work?', 'क्या मज़दूरी काम के 15 दिन के अंदर मिली?'),
      q('paid_into', 'choice', 'How were the wages paid?', 'मज़दूरी कैसे मिली?', {
        choices: [
          c('bank', 'Bank account', 'बैंक खाता', ['bank']),
          c('post_office', 'Post office account', 'डाकघर खाता', ['post office', 'dakghar']),
          c('cash', 'Cash', 'नकद', ['cash', 'haath mein']),
          c('not_paid', 'Not paid yet', 'अभी तक नहीं मिली', ['nahi mili', 'baaki hai']),
        ],
      }),
      q('grievance', 'long_text', 'Any complaint about the work or wages?', 'काम या मज़दूरी को लेकर कोई शिकायत?', { required: false }),
    ],
  },
  {
    // DAY-NRLM "Panchsutra": regular meetings, regular savings, regular inter-loaning, timely repayment, up-to-date books.
    id: 'shg_panchsutra',
    title: { en: 'Self-help group (SHG) check', hi: 'स्वयं सहायता समूह (SHG) जाँच' },
    forWho: 'NRLM staff · livelihood NGOs',
    basis: 'Follows the DAY-NRLM “Panchsutra” norms for SHGs',
    questions: [
      q('shg_name', 'text', 'Name of the group', 'समूह का नाम'),
      q('members', 'int', 'How many members are in the group?', 'समूह में कितनी सदस्य हैं?', { min: 5, max: 20 }),
      q('meeting_frequency', 'choice', 'How often does the group meet?', 'समूह की बैठक कितनी बार होती है?', {
        choices: [
          c('weekly', 'Every week', 'हर हफ़्ते', ['har hafte', 'saptahik']),
          c('fortnightly', 'Every two weeks', 'हर दो हफ़्ते', ['pandrah din']),
          c('monthly', 'Every month', 'हर महीने', ['mahine mein ek baar']),
          c('irregular', 'Not regularly', 'नियमित नहीं', ['kabhi kabhi']),
        ],
      }),
      q('monthly_saving_rs', 'number', 'How much does each member save a month (₹)?', 'हर सदस्य महीने में कितना बचाती है (₹)?', { min: 0, max: 5000 }),
      q('internal_loans', 'yes_no', 'Has the group given loans to its members this year?', 'क्या इस साल समूह ने सदस्यों को कर्ज़ दिया?'),
      q('repaid_on_time', 'yes_no', 'Are loans being repaid on time?', 'क्या कर्ज़ समय पर लौटाया जा रहा है?'),
      q('books_up_to_date', 'yes_no', 'Are the group’s books and registers up to date?', 'क्या समूह की किताबें और रजिस्टर अपडेट हैं?'),
      q('bank_loan', 'yes_no', 'Has the group received a bank loan or revolving fund?', 'क्या समूह को बैंक कर्ज़ या रिवॉल्विंग फंड मिला है?'),
      q('livelihood', 'long_text', 'What do members mainly use the money for?', 'सदस्य पैसे का ज़्यादातर किस काम में इस्तेमाल करती हैं?', { required: false }),
    ],
  },
  {
    id: 'research_interview',
    title: { en: 'Research interview with consent', hi: 'सहमति सहित शोध साक्षात्कार' },
    forWho: 'Professors · PhD scholars',
    basis: 'Recorded consent, demographics, open answers with audio',
    questions: [
      q('consent', 'yes_no', 'Do you agree to take part in this study and to be recorded?', 'क्या आप इस अध्ययन में भाग लेने और रिकॉर्ड होने के लिए सहमत हैं?'),
      q('age', 'int', 'How old are you?', 'आपकी उम्र कितनी है?', { min: 10, max: 110 }),
      q('gender', 'choice', 'Gender', 'लिंग', {
        choices: [c('female', 'Female', 'महिला', ['aurat', 'lady']), c('male', 'Male', 'पुरुष', ['aadmi']), c('other', 'Other / prefer not to say', 'अन्य / नहीं बताना चाहते')],
      }),
      q('education', 'choice', 'Highest level of schooling', 'सबसे ज़्यादा पढ़ाई', {
        choices: [
          c('none', 'No schooling', 'कोई पढ़ाई नहीं', ['anpadh']),
          c('primary', 'Primary (up to class 5)', 'प्राथमिक (5वीं तक)'),
          c('secondary', 'Secondary (up to class 10)', 'माध्यमिक (10वीं तक)', ['matric', 'dasvi']),
          c('higher_secondary', 'Higher secondary (class 12)', 'उच्च माध्यमिक (12वीं)', ['barvi', 'inter']),
          c('graduate', 'Graduate or above', 'स्नातक या उससे ज़्यादा', ['BA', 'graduation']),
        ],
      }),
      q('occupation', 'text', 'What work do you do?', 'आप क्या काम करते हैं?'),
      q('main_challenge', 'long_text', 'What is the biggest challenge your family faces today?', 'आज आपके परिवार की सबसे बड़ी परेशानी क्या है?'),
      q('story', 'audio', 'Tell us, in your own words, about a time this affected you', 'अपने शब्दों में बताइए, जब इससे आप पर असर पड़ा', { required: false }),
      q('follow_up', 'yes_no', 'May we contact you again for a follow-up?', 'क्या हम दोबारा बात करने के लिए आपसे संपर्क कर सकते हैं?', { required: false }),
    ],
  },
]
