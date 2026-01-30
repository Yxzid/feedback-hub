/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run `npm run deploy` to publish your worker
 *
 * Bind resources to your worker in `wrangler.jsonc`. After adding bindings, a type definition for the
 * `Env` object can be regenerated with `npm run cf-typegen`.
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */

export interface Env {
	DB: D1Database;
	AI: any;
  }
  
  type NewFeedback = {
	source?: string;
	text: string;
  };
  
  export default {
	async fetch(request: Request, env: Env): Promise<Response> {
	  const url = new URL(request.url);
  
	  // Health check
	  if (url.pathname === "/api/health") {
		const result = await env.DB.prepare("SELECT 1 as ok;").first();
		return Response.json({ ok: true, db: result });
	  }
  
	  // Create a feedback item
	  if (url.pathname === "/api/feedback" && request.method === "POST") {
		let body: NewFeedback;
		try {
		  body = (await request.json()) as NewFeedback;
		} catch {
		  return new Response("Invalid JSON body", { status: 400 });
		}
  
		const text = (body.text || "").trim();
		const source = (body.source || "unknown").trim();
  
		if (!text) {
		  return new Response("Missing 'text'", { status: 400 });
		}
  
		const insert = await env.DB.prepare(
		  `INSERT INTO feedback (source, text) VALUES (?, ?) RETURNING id, source, text, created_at;`
		)
		  .bind(source, text)
		  .first();
  
		return Response.json({ created: insert }, { status: 201 });
	  }
  
	  // List feedback items (most recent first)
	  if (url.pathname === "/api/feedback" && request.method === "GET") {
		const { results } = await env.DB.prepare(
		  `SELECT id, source, text, created_at, themes, sentiment, urgency, value_score, summary
		   FROM feedback
		   ORDER BY id DESC
		   LIMIT 50;`
		).all();
  
		return Response.json({ results });
	  }

	  // Analyse a feedback item and store results
if (
	url.pathname.startsWith("/api/feedback/") &&
	url.pathname.endsWith("/analyse") &&
	request.method === "POST"
  ) {
	const parts = url.pathname.split("/"); // ["", "api", "feedback", ":id", "analyse"]
	const id = Number(parts[3]);
  
	if (!Number.isFinite(id)) {
	  return new Response("Invalid id", { status: 400 });
	}
  
	const row = await env.DB.prepare("SELECT id, source, text FROM feedback WHERE id = ?")
	  .bind(id)
	  .first<{ id: number; source: string; text: string }>();
  
	if (!row) {
	  return new Response("Not found", { status: 404 });
	}
  
	const prompt = `You are a product feedback analyst.
  Return ONLY valid JSON with these keys:
  themes (array of 1-3 short strings),
  sentiment (one of: positive, neutral, negative),
  urgency (integer 1-5),
  value_score (integer 1-5),
  summary (one sentence, plain English).
  
  Feedback source: ${row.source}
  Feedback text: ${row.text}`;
  
	const aiResult = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
	  messages: [
		{ role: "system", content: "You output strictly valid JSON and nothing else." },
		{ role: "user", content: prompt },
	  ],
	});
  
	const raw = (aiResult?.response ?? "").trim();
  
	let parsed: any;
	try {
	  parsed = JSON.parse(raw);
	} catch {
	  return Response.json({ error: "AI did not return valid JSON", raw }, { status: 500 });
	}
  
	const themes = Array.isArray(parsed.themes) ? JSON.stringify(parsed.themes) : JSON.stringify([]);
	const sentiment = typeof parsed.sentiment === "string" ? parsed.sentiment : null;
	const urgency = Number.isFinite(parsed.urgency) ? parsed.urgency : null;
	const valueScore = Number.isFinite(parsed.value_score) ? parsed.value_score : null;
	const summary = typeof parsed.summary === "string" ? parsed.summary : null;
  
	await env.DB.prepare(
	  `UPDATE feedback
	   SET themes = ?, sentiment = ?, urgency = ?, value_score = ?, summary = ?
	   WHERE id = ?`
	)
	  .bind(themes, sentiment, urgency, valueScore, summary, id)
	  .run();
  
	return Response.json({
	  id,
	  analysis: {
		themes: JSON.parse(themes),
		sentiment,
		urgency,
		value_score: valueScore,
		summary,
	  },
	});
  }

	  if (url.pathname === "/test") {
		return new Response(
		  `<!doctype html>
	  <html>
		<body style="font-family: sans-serif; max-width: 720px; margin: 40px auto;">
		  <h1>Feedback Hub Test</h1>
		  <p>Use this page to create a feedback item.</p>
	  
		  <label>Source</label><br/>
		  <input id="source" value="discord" style="width: 100%; padding: 8px;"/><br/><br/>
	  
		  <label>Feedback text</label><br/>
		  <textarea id="text" style="width: 100%; height: 120px; padding: 8px;"></textarea><br/><br/>
	  
		  <button id="btn" style="padding: 10px 14px;">Create feedback</button>
		  <button id="analyse" style="padding: 10px 14px; margin-left: 8px;">Analyse latest</button>
		  <div style="height: 8px;"></div>
	  
		  <pre id="out" style="background: #f5f5f5; padding: 12px; margin-top: 16px;"></pre>
	  
		  <script>
		  document.getElementById("out").textContent = "Script loaded OK";
		  document.getElementById("btn").onclick = async () => {
			const source = document.getElementById("source").value;
			const text = document.getElementById("text").value;
		
			const res = await fetch("/api/feedback", {
			  method: "POST",
			  headers: { "Content-Type": "application/json" },
			  body: JSON.stringify({ source, text })
			});
		
			const data = await res.json().catch(() => ({}));
			document.getElementById("out").textContent =
			"Create status: " + res.status + "\\n" + JSON.stringify(data, null, 2);
		  };
		
		  document.getElementById("analyse").onclick = async () => {
			document.getElementById("out").textContent = "Analyse button clicked...";
		
			const listRes = await fetch("/api/feedback");
			const listData = await listRes.json();
			const latest = listData.results && listData.results[0];
		
			if (!latest) {
			  document.getElementById("out").textContent = "No feedback items found to analyse.";
			  return;
			}
		
			const res = await fetch("/api/feedback/" + latest.id + "/analyse", { method: "POST" });
			const data = await res.json().catch(() => ({}));
		
			document.getElementById("out").textContent =
			"Analyse status: " + res.status + "\\n" + JSON.stringify(data, null, 2);
		  };
		  </script>
		</body>
	  </html>`,
		  { headers: { "Content-Type": "text/html; charset=utf-8" } }
		);
	  }
	  return new Response("Hello World");
	},
  };