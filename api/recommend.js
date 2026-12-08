const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const MODEL_NAME = "gemini-3.8-flash";

async function getAiRecommendationsFromGemini(restaurantsList, preferences) {
    if (!GEMINI_API_KEY) {
        throw new Error("Missing GEMINI_API_KEY in environment variables.");
    }

    const prompt = `
You are a professional Michelin restaurant recommendation assistant.

[MANDATORY CONSTRAINT]:
The recommended restaurant MUST have an eco-friendly award or certification ("ecoAward" is NOT null).

[USER PREFERENCES]:
- Desired Price Tier / Occasion: ${preferences.budget_tier || 'Any'}
- Desired Region: ${preferences.preferred_region || 'Any'}
- Desired Cuisine: ${preferences.preferred_cuisine || 'Any'}
- Desired Facilities: ${JSON.stringify(preferences.facility_highlights || [])}

[CANDIDATE RESTAURANTS]:
${JSON.stringify(restaurantsList)}

[TASK]:
1. Filter candidates strictly having an ecoAward (ecoAward != null).
2. Choose the ONE restaurant that best matches the user's desired price tier (e.g. Low = economical/casual, Average = mid-range, Little Bit Above Average = refined/1-2 stars, Premium Expenditure = luxury/3 stars), region, cuisine, and facilities.
3. Write a concise, persuasive 1-sentence reason explaining why this restaurant suits the user's preferences.
   - CRITICAL: Do NOT include prefixes like "AI Smart Analysis:", "Tailored for you:", or repeat the restaurant's name at the start. Start directly with the descriptive reason.
   - CRITICAL: Do NOT mention about sustainability or ecoAward of the restaurant.
   - Provide this reason in THREE languages: "en", "zh-HK", and "zh-CN".

Respond ONLY in valid JSON matching this schema:
{
  "recommend_hotel_id": <number>,
  "nudge_text": {
    "en": "<reason in English>",
    "zh-HK": "<reason in Traditional Chinese>",
    "zh-CN": "<reason in Simplified Chinese>"
  }
}
`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent`;
    const requestBody = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    let response;
    try {
        response = await fetch(endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": GEMINI_API_KEY
            },
            body: JSON.stringify(requestBody),
            signal: controller.signal
        });
    } finally {
        clearTimeout(timeoutId);
    }

    const rawResponseText = await response.text();
    if (!response.ok) {
        throw new Error(`Gemini API Error (${response.status}): ${rawResponseText}`);
    }

    const data = JSON.parse(rawResponseText);
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    const cleanJson = content.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleanJson);

    return {
        recommend_hotel_id: parsed.recommend_hotel_id || 46,
        nudge_text: parsed.nudge_text || null
    };
}

module.exports = async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

    if (req.method === "OPTIONS") return res.status(200).end();

    if (req.method === "POST") {
        try {
            const { restaurants, preferences = {} } = req.body || {};
            const result = await getAiRecommendationsFromGemini(restaurants || [], preferences);

            return res.status(200).json({
                recommend_hotel_id: result.recommend_hotel_id,
                nudge_text: result.nudge_text,
                source: "Gemini_Live"
            });
        } catch (err) {
            return res.status(500).json({
                error: err.message,
                recommend_hotel_id: 46,
                nudge_text: null,
                source: "Fallback"
            });
        }
    }
    return res.status(405).json({ error: "Method Not Allowed" });
};