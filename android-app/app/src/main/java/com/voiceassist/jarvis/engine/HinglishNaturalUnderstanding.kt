package com.voiceassist.jarvis.engine

import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * Natural Hinglish, Hindi (Devanagari), and English command normalizer & offline smart utilities:
 *  - Converts common Devanagari words & Hindi number words into canonical Hinglish tokens
 *  - Splits safe compound commands ("Torch on karo aur brightness full karo")
 *  - Evaluates offline voice math ("250 plus 480", "18 percent of 1500", "45 guna 12")
 *  - Converts everyday units offline (km/miles, kg/lbs, C/F, ft/cm, GB/MB)
 *  - Provides natural Hinglish small-talk, jokes, motivation, coin toss, dice roll, and command guide
 */
object HinglishNaturalUnderstanding {

    private val DEVANAGARI_MAP = listOf(
        // Wake & greetings
        "हे जार्विस" to "hey jarvis",
        "जार्विस" to "jarvis",
        "फ्राइडे" to "friday",
        "नमस्ते" to "namaste",
        "शुक्रिया" to "thanks",
        "धन्यवाद" to "thanks",
        // Actions & verbs
        "वीडियो रिकॉर्ड करो" to "video record karo",
        "वीडियो बनाओ" to "video banao",
        "वीडियो बंद करो" to "video stop karo",
        "रिकॉर्डिंग बंद करो" to "recording stop karo",
        "ऑडियो रिकॉर्ड करो" to "audio record karo",
        "वॉइस रिकॉर्ड" to "voice record",
        "सेल्फी लो" to "selfie lo",
        "फोटो खींचो" to "photo khicho",
        "कैमरा खोलो" to "camera open karo",
        "कैमरा" to "camera",
        "वीडियो" to "video",
        "टॉर्च" to "torch",
        "फ्लैशलाइट" to "flashlight",
        "लाइट जलाओ" to "torch on karo",
        "लाइट बंद करो" to "torch off karo",
        "गाना बजाओ" to "gaana bajao",
        "गाना चलाओ" to "gaana bajao",
        "गाना रोको" to "gaana roko",
        "अगला गाना" to "agla gaana",
        "पिछला गाना" to "pichla gaana",
        "गाना" to "gaana",
        "म्यूजिक" to "music",
        "सॉन्ग" to "song",
        "नोटिफिकेशन" to "notification",
        "मैसेज" to "message",
        "व्हाट्सएप" to "whatsapp",
        "यूट्यूब" to "youtube",
        "गूगल" to "google",
        "मैप्स" to "maps",
        "इंस्टाग्राम" to "instagram",
        "वाईफाई" to "wifi",
        "वाई-फाई" to "wifi",
        "ब्लूटूथ" to "bluetooth",
        "हॉटस्पॉट" to "hotspot",
        "लोकेशन" to "location",
        "साइलेंट" to "silent",
        "वाइब्रेट" to "vibrate",
        "वॉल्यूम" to "volume",
        "आवाज बढ़ाओ" to "volume up",
        "आवाज़ बढ़ाओ" to "volume up",
        "आवाज कम करो" to "volume down",
        "आवाज़ कम करो" to "volume down",
        "म्यूट" to "mute",
        "ब्राइटनेस" to "brightness",
        "बैटरी" to "battery",
        "स्टोरेज" to "storage",
        "अलार्म" to "alarm",
        "टाइमर" to "timer",
        "रिमाइंडर" to "reminder",
        "नोट लिखो" to "note likho",
        "नोट" to "note",
        "शॉपिंग लिस्ट" to "shopping list",
        "कैलेंडर" to "calendar",
        "मीटिंग" to "meeting",
        "कॉल" to "call",
        "फोन" to "phone",
        "फ़ोन" to "phone",
        "नंबर" to "number",
        "स्पीकर" to "speaker",
        "मौसम" to "mausam",
        "खबर" to "news",
        "समय" to "time",
        "टाइम" to "time",
        "तारीख" to "date",
        "रास्ता" to "rasta",
        "पास में" to "paas me",
        "नजदीक" to "nearby",
        "जोक सुनाओ" to "joke sunao",
        "चुटकुला" to "joke",
        "मोटिवेशन" to "motivation",
        "दोबारा बोलो" to "repeat",
        "फिर से बोलो" to "repeat",
        // Common contact words
        "मम्मी" to "mom",
        "माँ" to "mom",
        "मां" to "mom",
        "पापा" to "papa",
        "भाई" to "bhai",
        "ऑफिस" to "office",
        "घर" to "home",
        "राम" to "ram",
        "प्रिया" to "priya",
        "राहुल" to "rahul",
        "अमित" to "amit",
        "अजय" to "ajay",
        "रोहित" to "rohit",
        "विकास" to "vikas",
        "सूरज" to "suraj",
        // Math & verbs
        "जोड़" to "plus",
        "प्लस" to "plus",
        "घटा" to "minus",
        "माइनस" to "minus",
        "गुणा" to "multiply",
        "गुना" to "multiply",
        "भाग" to "divide",
        "प्रतिशत" to "percent",
        "ऑन करो" to "on karo",
        "ऑफ करो" to "off karo",
        "बंद करो" to "band karo",
        "चालू करो" to "chalu karo",
        "खोलो" to "kholo",
        "खोल दो" to "khol do",
        "लगाओ" to "lagao",
        "बजाओ" to "bajao",
        "पढ़ो" to "padho",
        "बताओ" to "batao",
        "सुनाओ" to "sunao",
        "भेजो" to "bhejo",
        "सर्च करो" to "search karo",
        "ढूंढो" to "dhundo",
        "करो" to "karo",
        "और" to "aur",
        "को" to "ko",
        "का" to "ka",
        "की" to "ki",
        "में" to "me",
        "पर" to "par",
        // Hindi number words
        "सौ" to "100",
        "पचास" to "50",
        "चालीस" to "40",
        "तीस" to "30",
        "पच्चीस" to "25",
        "बीस" to "20",
        "पंद्रह" to "15",
        "दस" to "10",
        "नौ" to "9",
        "आठ" to "8",
        "सात" to "7",
        "छह" to "6",
        "पांच" to "5",
        "पाँच" to "5",
        "चार" to "4",
        "तीन" to "3",
        "दो" to "2",
        "एक" to "1"
    )

    private val FILLER_PREFIX_REGEX = Regex(
        "^(?:zara|jara|please|pls|bhai|yaar|dost|ek\\s+kaam\\s+karo|sun|suno|accha|achha|well)\\s+",
        RegexOption.IGNORE_CASE
    )

    fun normalize(raw: String): String {
        var text = raw.trim()
        for ((hi, en) in DEVANAGARI_MAP) {
            if (text.contains(hi)) {
                text = text.replace(hi, en)
            }
        }
        // Replace spoken Hinglish number words when paired with timers/volume/brightness
        text = text.replace(Regex("\\s+"), " ").trim()
        var stripped = text
        repeat(3) {
            stripped = stripped.replace(FILLER_PREFIX_REGEX, "").trim()
        }
        return stripped.ifBlank { text }
    }

    /**
     * Splits safe multi-command utterances like "Torch on karo aur brightness full karo"
     * without breaking message bodies (WhatsApp, SMS, Notes, Reminders, Replies, Email).
     */
    fun splitCompoundCommands(cleaned: String): List<String> {
        val lower = cleaned.lowercase(Locale.ROOT)
        val unsafeForSplit = listOf(
            "whatsapp ", "sms ", "reply", "jawab", "note ", "remind", "reminder",
            "email", "mail bhejo", "shopping list", "copy ", "share ", "plus", "minus"
        )
        if (unsafeForSplit.any { lower.contains(it) }) {
            return listOf(cleaned)
        }
        val parts = cleaned.split(Regex("\\s+(?:aur|and|phir|fir|then)\\s+", RegexOption.IGNORE_CASE))
            .map { it.trim() }
            .filter { it.length >= 3 }
        return if (parts.size in 2..3) parts else listOf(cleaned)
    }

    /**
     * Offline Voice Calculator supporting +, -, *, /, %, "X percent of Y", "square root of X",
     * and Hinglish math ("250 plus 480", "45 guna 12", "1500 ka 18 percent").
     */
    fun tryEvaluateMath(raw: String): Pair<String, String>? {
        val lower = raw.trim().lowercase(Locale.ROOT)
            .replace("kitna hota hai", "")
            .replace("kitna hoga", "")
            .replace("calculate", "")
            .replace("what is", "")
            .replace("kya hota hai", "")
            .replace("=", "")
            .trim()

        // 1. Square root ("square root of 144", "root 81")
        val sqrtMatch = Regex("(?:square\\s+root|sqrt|root)\\s+(?:of\\s+)?(\\d+(?:\\.\\d+)?)").find(lower)
        if (sqrtMatch != null) {
            val v = sqrtMatch.groupValues[1].toDoubleOrNull() ?: return null
            if (v < 0) return null
            val res = formatNumber(sqrt(v))
            return "Root ${formatNumber(v)} ka answer $res hota hai." to "Calc: $res"
        }

        // 2. Percentage ("18 percent of 1500" or "1500 ka 18 percent")
        val pctEn = Regex("(\\d+(?:\\.\\d+)?)\\s*(?:%|percent|pratishat)\\s+(?:of|ka)\\s+(\\d+(?:\\.\\d+)?)").find(lower)
        if (pctEn != null) {
            val pct = pctEn.groupValues[1].toDoubleOrNull() ?: return null
            val base = pctEn.groupValues[2].toDoubleOrNull() ?: return null
            val ans = (pct / 100.0) * base
            val f = formatNumber(ans)
            return "${formatNumber(base)} ka ${formatNumber(pct)} percent $f hota hai." to "Calc: $f"
        }
        val pctHi = Regex("(\\d+(?:\\.\\d+)?)\\s+ka\\s+(\\d+(?:\\.\\d+)?)\\s*(?:%|percent|pratishat)").find(lower)
        if (pctHi != null) {
            val base = pctHi.groupValues[1].toDoubleOrNull() ?: return null
            val pct = pctHi.groupValues[2].toDoubleOrNull() ?: return null
            val ans = (pct / 100.0) * base
            val f = formatNumber(ans)
            return "${formatNumber(base)} ka ${formatNumber(pct)} percent $f hota hai." to "Calc: $f"
        }

        // 3. Binary arithmetic ("250 plus 480", "45 * 12", "1000 divided by 4")
        val binRegex = Regex(
            "(-?\\d+(?:\\.\\d+)?)\\s*(\\+|-|\\*|×|x|/|÷|plus|jod|minus|ghata|times|into|multiply|multiplied\\s+by|guna|divide|divided\\s+by|bhaag|by)\\s*(-?\\d+(?:\\.\\d+)?)"
        )
        val m = binRegex.find(lower) ?: return null
        val a = m.groupValues[1].toDoubleOrNull() ?: return null
        val op = m.groupValues[2].trim()
        val b = m.groupValues[3].toDoubleOrNull() ?: return null

        val result = when {
            op in listOf("+", "plus", "jod") -> a + b
            op in listOf("-", "minus", "ghata") -> a - b
            op in listOf("*", "×", "x", "times", "into", "multiply", "multiplied by", "guna") -> a * b
            op in listOf("/", "÷", "divide", "divided by", "bhaag", "by") -> {
                if (abs(b) < 1e-9) return "Zero se divide nahi kiya ja sakta." to "Math Error"
                a / b
            }
            else -> return null
        }
        val formatted = formatNumber(result)
        return "${formatNumber(a)} aur ${formatNumber(b)} ka answer $formatted hota hai." to "Calc: $formatted"
    }

    /**
     * Offline everyday unit converter (km/miles, kg/lbs, C/F, feet/cm, inch/cm, meter/feet, GB/MB).
     */
    fun tryConvertUnits(raw: String): Pair<String, String>? {
        val lower = raw.trim().lowercase(Locale.ROOT)
        val regex = Regex(
            "(-?\\d+(?:\\.\\d+)?)\\s*(km|kilometer|kilometers|mile|miles|kg|kilogram|kilo|lb|lbs|pound|pounds|celsius|c|fahrenheit|f|feet|foot|ft|cm|centimeter|inch|inches|meter|meters|m|gb|mb)\\s+(?:to|in|into|me|mein)\\s+(km|kilometer|kilometers|mile|miles|kg|kilogram|kilo|lb|lbs|pound|pounds|celsius|c|fahrenheit|f|feet|foot|ft|cm|centimeter|inch|inches|meter|meters|m|gb|mb)\\b"
        )
        val m = regex.find(lower) ?: return null
        val v = m.groupValues[1].toDoubleOrNull() ?: return null
        val from = canonicalUnit(m.groupValues[2])
        val to = canonicalUnit(m.groupValues[3])
        if (from == to) return "${formatNumber(v)} $from hi rahega." to "Convert"

        val converted: Double? = when (from to to) {
            "km" to "miles" -> v * 0.621371
            "miles" to "km" -> v * 1.60934
            "kg" to "pounds" -> v * 2.20462
            "pounds" to "kg" -> v * 0.453592
            "celsius" to "fahrenheit" -> (v * 9.0 / 5.0) + 32.0
            "fahrenheit" to "celsius" -> (v - 32.0) * 5.0 / 9.0
            "feet" to "cm" -> v * 30.48
            "cm" to "feet" -> v / 30.48
            "inch" to "cm" -> v * 2.54
            "cm" to "inch" -> v / 2.54
            "meter" to "feet" -> v * 3.28084
            "feet" to "meter" -> v / 3.28084
            "gb" to "mb" -> v * 1024.0
            "mb" to "gb" -> v / 1024.0
            else -> null
        }
        if (converted == null) return null
        val fIn = formatNumber(v)
        val fOut = formatNumber(converted)
        return "$fIn $from lagbhag $fOut $to ke barabar hota hai." to "$fIn $from = $fOut $to"
    }

    private fun canonicalUnit(u: String): String = when (u) {
        "km", "kilometer", "kilometers" -> "km"
        "mile", "miles" -> "miles"
        "kg", "kilogram", "kilo" -> "kg"
        "lb", "lbs", "pound", "pounds" -> "pounds"
        "c", "celsius" -> "celsius"
        "f", "fahrenheit" -> "fahrenheit"
        "ft", "foot", "feet" -> "feet"
        "cm", "centimeter" -> "cm"
        "inch", "inches" -> "inch"
        "m", "meter", "meters" -> "meter"
        "gb" -> "gb"
        "mb" -> "mb"
        else -> u
    }

    private fun formatNumber(value: Double): String {
        val roundedInt = value.roundToInt()
        return if (abs(value - roundedInt) < 1e-6) {
            roundedInt.toString()
        } else {
            String.format(Locale.US, "%.2f", value).trimEnd('0').trimEnd('.')
        }
    }

    fun tryFunOrSmallTalk(lower: String, assistantName: String): Pair<String, String>? {
        // Coin toss
        if (Regex("\\b(coin|sikka|toss|flip\\s+a\\s+coin|heads\\s+or\\s+tails)\\b").containsMatchIn(lower)) {
            val side = if (Random.nextBoolean()) "Heads" else "Tails"
            return "Sikka uchhala — $side aaya hai!" to "Coin: $side"
        }

        // Dice roll
        if (Regex("\\b(dice|pasa|roll\\s+a?\\s*dice|ludo)\\b").containsMatchIn(lower)) {
            val roll = Random.nextInt(1, 7)
            return "Dice roll kiya — $roll aaya hai!" to "Dice: $roll"
        }

        // Random number ("1 se 100 random number batao")
        if (Regex("\\b(random\\s+number|koi\\s+number\\s+batao|lucky\\s+number)\\b").containsMatchIn(lower)) {
            val nums = Regex("\\b(\\d+)\\b").findAll(lower).mapNotNull { it.groupValues[1].toIntOrNull() }.toList()
            val min = if (nums.size >= 2) minOf(nums[0], nums[1]) else 1
            val max = if (nums.size >= 2) maxOf(nums[0], nums[1]) else 100
            val pick = Random.nextInt(min, max + 1)
            return "$min se $max ke beech random number hai $pick." to "Random: $pick"
        }

        // Joke
        if (Regex("\\b(joke|chutkula|hasao|funny|comedy)\\b").containsMatchIn(lower)) {
            val jokes = listOf(
                "Teacher: Batao 1869 me kya hua tha? Student: Gandhi ji ka janm. Teacher: Aur 1872 me? Student: Gandhi ji 3 saal ke ho gaye the!",
                "Wi-Fi aur pyaar me kya fark hai? Pyaar door jaane par badhta hai, aur Wi-Fi door jaane par disconnect ho jata hai!",
                "Mera phone bola: battery low hai. Maine kaha: bhai main bhi subah se low energy pe chal raha hoon, adjust kar le!",
                "Doctor: Aapko aaram ki zaroorat hai, neend ki goli de raha hoon. Patient: Kab khaani hai? Doctor: Aapko nahi, aapke phone ko!"
            )
            return jokes[Random.nextInt(jokes.size)] to "Hinglish Joke"
        }

        // Motivation
        if (Regex("\\b(motivat|quote|suvichar|inspire|himmat)\\b").containsMatchIn(lower)) {
            val quotes = listOf(
                "Har roz thoda sa progress bhi bade badlav laata hai — bas rukna mat Boss!",
                "Mushkil raaste aksar khoobsurat manzil tak le jaate hain. Aaj ka focus 100 percent rakho!",
                "Kal ki chinta chhodo, aaj ka ek kaam poore dil se complete karo — jeet pakki hai!",
                "Jo log roz consistency rakhte hain, unke liye koi bhi goal impossible nahi hota."
            )
            return quotes[Random.nextInt(quotes.size)] to "Daily Motivation"
        }

        // Polite small-talk
        if (Regex("\\b(thank\\s*you|thanks|shukriya|dhanyawad|bahut\\s+badiya|nice|awesome|great\\s+job)\\b").containsMatchIn(lower)) {
            return "Hamesha hazir hoon Boss! Koi aur kaam ho to bas bol dijiye." to "Welcome"
        }
        if (Regex("\\b(kaise\\s+ho|how\\s+are\\s+you|kya\\s+haal|sab\\s+theek)\\b").containsMatchIn(lower)) {
            return "Main bilkul fit aur 100 percent active hoon! Aap batayein, aaj kya kaam karna hai?" to "Feeling Great"
        }
        if (Regex("\\b(who\\s+are\\s+you|tum\\s+kaun\\s+ho|apna\\s+naam|what\\s+is\\s+your\\s+name)\\b").containsMatchIn(lower)) {
            return "Main $assistantName hoon — aapka personal hands-free Hinglish mobile assistant." to assistantName
        }
        if (Regex("\\b(bye|goodbye|tata|milte\\s+hain|see\\s+you)\\b").containsMatchIn(lower)) {
            return "Bye Boss! Jab zaroorat ho bas 'Hey $assistantName' bol dena." to "Standby"
        }
        return null
    }

    /**
     * Full categorized voice command cheatsheet displayed inside the Android APK "All Commands" guide.
     */
    val COMMAND_GUIDE_CATEGORIES: List<Pair<String, List<String>>> = listOf(
        "Calls & Contacts" to listOf(
            "Call Ram",
            "Call Mom on speaker",
            "Redial last call",
            "Missed call par wapas call karo",
            "Mom ka number batao"
        ),
        "Camera, Selfie & Video" to listOf(
            "Video record karo",
            "Front camera se video banao",
            "Video stop karo",
            "Selfie lo",
            "Photo khicho",
            "Audio record karo"
        ),
        "Music & Media" to listOf(
            "Play the music",
            "YouTube par Kesariya bajao",
            "Offline gaana bajao",
            "Agla gaana",
            "Music pause karo",
            "Volume mute karo",
            "Volume 80 percent karo"
        ),
        "Notifications, WhatsApp, SMS & Email" to listOf(
            "Koi pending notification hai?",
            "Kiska notification hai?",
            "Notifications padh ke batao",
            "Priya ko reply karo 5 minute me aaya",
            "WhatsApp Rahul hello bhai",
            "SMS Mom pahunch gaya",
            "Email bhejo Rahul ko subject Update body Meeting ready"
        ),
        "Phone Controls & Settings" to listOf(
            "Torch on karo",
            "Torch on karo aur brightness full karo",
            "Phone silent karo",
            "Do Not Disturb on karo",
            "Auto rotate on karo",
            "Hotspot settings kholo",
            "Location settings kholo",
            "Phone health batao"
        ),
        "Search, Shopping & Maps" to listOf(
            "YouTube par cooking recipe search karo",
            "Amazon par power bank dhundo",
            "Flipkart par shoes search karo",
            "Play Store par Telegram search karo",
            "Paas me petrol pump dikhao",
            "Airport ka rasta dikhao"
        ),
        "Math, Units, Notes & Timers" to listOf(
            "250 plus 480 kitna hota hai",
            "1500 ka 18 percent kitna hota hai",
            "10 km in miles",
            "Shopping list me doodh add karo",
            "Shopping list clear karo",
            "Alarms dikhao",
            "10 minute ka timer lagao"
        ),
        "Smart Routines, Tools & Fun" to listOf(
            "Good morning Jarvis",
            "Office mode on karo",
            "Good night Jarvis",
            "Copy karo mera address",
            "Emergency help",
            "Coin toss karo",
            "Dice roll karo",
            "Ek joke sunao",
            "Motivation quote sunao",
            "Dobara bolo"
        )
    )
}
