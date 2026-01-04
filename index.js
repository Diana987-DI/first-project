import { App, LogLevel } from "@slack/bolt";
import axios from "axios";
import * as cheerio from "cheerio";
import { config } from "dotenv";

config();

const {
  SLACK_BOT_TOKEN,
  SLACK_APP_TOKEN,
  DEEPSEEK_API_KEY,
  POLICY_URL = "https://resources.workable.com/company-holiday-policy",
} = process.env;

let policyText = "";

async function loadPolicy() {
  const { data } = await axios.get(POLICY_URL, { timeout: 10000 });
  const $ = cheerio.load(data);

  policyText = $("article, main, body")
    .first()
    .text()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000);

  console.log(`Policy loaded (${policyText.length} chars)`);
}

async function askAI(question) {
  const res = await axios.post(
    "https://api.deepseek.com/v1/chat/completions",
    {
      model: "deepseek-chat",
      messages: [
        {
          role: "system",
          content:
            "You are an HR assistant. Answer ONLY using the provided company holiday policy. " +
            "If the answer is not in the policy, say: 'The policy does not specify this.'",
        },
        {
          role: "user",
          content: `POLICY:\n${policyText}\n\nQUESTION:\n${question}`,
        },
      ],
      temperature: 0.2,
      max_tokens: 400,
    },
    {
      headers: {
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    }
  );

  return res.data.choices[0].message.content.trim();
}

const app = new App({
  token: SLACK_BOT_TOKEN,
  appToken: SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: LogLevel.INFO,
});

const extractQuestion = (text) => text.replace(/<@.*?>/, "").trim();

app.event("app_mention", async ({ event, say }) => {
  try {
    const question = extractQuestion(event.text);
    const answer = await askAI(question);

    await say({
      text: `${answer}\n\nSource: ${POLICY_URL}`,
      thread_ts: event.thread_ts || event.ts,
    });
  } catch (err) {
    console.error(err.message);
    await say("Sorry, something went wrong. Please try again.");
  }
});

(async () => {
  if (!SLACK_BOT_TOKEN || !SLACK_APP_TOKEN || !DEEPSEEK_API_KEY) {
    console.error("Missing environment variables");
    process.exit(1);
  }

  await loadPolicy();
  await app.start();
  console.log("Slack AI Assistant running (Socket Mode)");
})();
