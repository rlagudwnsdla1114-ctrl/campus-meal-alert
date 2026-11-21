import { load } from "cheerio";
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { MealType } from "../ai-recommendation/src/types.ts";

export const SOURCE_URL =
  "https://www.cnsu.ac.kr/univ/unilife/facilities/menu.do";
export const CAFETERIA_ID = "cnsu-main";
const TYPES: Record<string, MealType> = {
  조식: "breakfast",
  아침: "breakfast",
  중식: "lunch",
  점심: "lunch",
  석식: "dinner",
  저녁: "dinner",
};
export interface CollectedMeal {
  date: string;
  meal: MealType;
  status: "available" | "closed" | "unknown";
  foods: string[];
  sourceUrl: string;
}
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const key = (s: string) =>
  s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
function dateString(year: number, month: number, day: number) {
  const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  )
    throw new Error("식단 날짜를 해석하지 못했어요.");
  return date;
}
function entry(
  date: string,
  meal: MealType,
  lines: string[],
  sourceUrl: string,
): CollectedMeal {
  const foods = [...new Set(lines.map(clean).filter(Boolean))];
  const joined = foods.join(" ");
  if (
    !foods.length ||
    /^[-–—\s]+$/.test(joined) ||
    /미정|미등록|확인\s*중/.test(joined)
  )
    return { date, meal, status: "unknown", foods: [], sourceUrl };
  if (
    /^(휴무|미운영|운영\s*없음|식사\s*없음|공휴일|급식\s*없음)(\s*\([^)]*\))?$/.test(
      joined,
    )
  )
    return { date, meal, status: "closed", foods: [], sourceUrl };
  if (
    foods.some(
      (f) =>
        f.length > 150 || /원산지|식단표|양해|변경\s*안내|운영\s*안내/.test(f),
    )
  )
    throw new Error("식단에 안내 문구가 섞여 있어 확인이 필요해요.");
  return { date, meal, status: "available", foods, sourceUrl };
}

export function parseHtml(html: string) {
  const $ = load(html);
  const section = $(".content-div.date");
  const period = section
    .find(".top")
    .text()
    .match(
      /(20\d{2})\.(\d{1,2})\.(\d{1,2})[\s\S]*?~\s*(20\d{2})\.(\d{1,2})\.(\d{1,2})/,
    );
  if (!period) throw new Error("학교 식단표의 주간 날짜를 찾을 수 없어요.");
  const start = dateString(+period[1], +period[2], +period[3]);
  const end = dateString(+period[4], +period[5], +period[6]);
  const headers = section.find(".diet-head li").toArray().slice(2);
  if (headers.length < 1 || headers.length > 7)
    throw new Error("식단 날짜 열이 변경됐어요.");
  const dates = headers.map((el) => {
    const match = $(el)
      .text()
      .match(/(\d{1,2})\.(\d{1,2})/);
    if (!match) throw new Error("날짜 열을 읽지 못했어요.");
    const year = +match[1] < +period[2] ? +period[4] : +period[1];
    const date = dateString(year, +match[1], +match[2]);
    if (date < start || date > end)
      throw new Error("식단 날짜와 주간 범위가 맞지 않아요.");
    return date;
  });
  if (new Set(dates).size !== dates.length)
    throw new Error("중복 날짜 열이에요.");
  const meals: CollectedMeal[] = [];
  const seen = new Set<MealType>();
  section.find(".diet-body > ul").each((_, row) => {
    const cells = $(row).children("li").toArray();
    const meal = TYPES[clean($(cells[0]).text())];
    if (!meal || seen.has(meal) || cells.length !== dates.length + 2)
      throw new Error("식단 행 구조가 변경됐어요.");
    seen.add(meal);
    dates.forEach((date, i) => {
      const cell = $(cells[i + 2]).clone();
      cell.find("br").replaceWith("\n");
      meals.push(entry(date, meal, cell.text().split(/\n/), SOURCE_URL));
    });
  });
  if (seen.size !== 3)
    throw new Error("세 끼의 운영 정보를 모두 읽지 못했어요.");
  const pdfs = $('select[name="FILE_KEY"] option')
    .toArray()
    .filter((el) => /식단표/.test($(el).text()))
    .slice(0, 2)
    .map((el) => {
      const id = $(el).attr("value");
      if (!id || !/^[A-Fa-f0-9]{20,64}$/.test(id))
        throw new Error("PDF 첨부 주소가 변경됐어요.");
      return {
        url: `https://www.cnsu.ac.kr/attachment/${id}.do`,
        title: clean($(el).text()),
      };
    });
  return { meals, pdfs };
}

export async function parsePdf(
  bytes: Uint8Array,
  sourceUrl: string,
  attachmentTitle = "",
) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const doc = await task.promise;
  try {
    if (doc.numPages !== 1) throw new Error("PDF 표 페이지 구조가 변경됐어요.");
    const page = await doc.getPage(1);
    const text = await page.getTextContent();
    const items = text.items.flatMap((item) =>
      "str" in item && item.str.trim()
        ? [
            {
              text: clean(item.str),
              x: item.transform[4],
              y: item.transform[5],
              width: item.width,
            },
          ]
        : [],
    );
    const title = items.find((i) => /주간식단표/.test(i.text));
    const rangePattern =
      /(?:\(|\s)((?:20)?\d{2})\.(\d{1,2})\.(\d{1,2})\s*~\s*(?:((?:20)?\d{2})\.)?(\d{1,2})\.(\d{1,2})/;
    // 일부 PDF 제목은 벡터로 그려져 추출되지 않는다. 공식 첨부 제목의 명시된 연도만 보조 사용.
    const range =
      title?.text.match(rangePattern) ?? attachmentTitle.match(rangePattern);
    if (!range) throw new Error("PDF의 연도·기간을 확인할 수 없어요.");
    const year = +range[1] < 100 ? 2000 + +range[1] : +range[1];
    const endYear = range[4]
      ? +range[4] < 100
        ? 2000 + +range[4]
        : +range[4]
      : year + (+range[5] < +range[2] ? 1 : 0);
    const start = dateString(year, +range[2], +range[3]);
    const end = dateString(endYear, +range[5], +range[6]);
    const columns = items
      .filter((i) => /^\d{1,2}월\s*\d{1,2}일/.test(i.text))
      .sort((a, b) => a.x - b.x);
    if (
      columns.length < 1 ||
      columns.length > 7 ||
      columns.some((c) => Math.abs(c.y - columns[0].y) > 3)
    )
      throw new Error("PDF 날짜 열 구조가 변경됐어요.");
    const ops = await page.getOperatorList();
    const boxes: number[][] = [];
    ops.fnArray.forEach((op, i) => {
      if (op === OPS.constructPath) {
        const box = ops.argsArray[i]?.[2];
        if (box?.length === 4) boxes.push(Array.from(box));
      }
    });
    const centers = columns.map((c) => c.x + c.width / 2);
    const meals: CollectedMeal[] = [];
    for (const label of ["아침", "점심", "저녁"]) {
      const marker = items.find((i) => i.text === label && i.x < columns[0].x);
      if (!marker) throw new Error("PDF 끼니 구분을 확인하지 못했어요.");
      // 학교 표의 색칠된 왼쪽 끼니 셀 경계를 사용한다. 고정 픽셀/고정 메뉴 개수로 추정하지 않는다.
      const box = boxes
        .filter(
          (b) =>
            b[0] <= marker.x &&
            b[2] >= marker.x + marker.width &&
            b[1] < marker.y &&
            b[3] > marker.y &&
            b[2] < columns[0].x &&
            b[3] - b[1] > 30,
        )
        .sort((a, b) => a[3] - a[1] - (b[3] - b[1]))[0];
      if (!box) throw new Error("PDF 표 경계를 확인하지 못했어요.");
      columns.forEach((column, index) => {
        const match = column.text.match(/(\d{1,2})월\s*(\d{1,2})일/)!;
        const date = dateString(
          +match[1] < +range[2] ? endYear : year,
          +match[1],
          +match[2],
        );
        if (date < start || date > end)
          throw new Error("PDF 날짜 범위가 맞지 않아요.");
        const left =
          index === 0 ? box[2] : (centers[index - 1] + centers[index]) / 2;
        const right =
          index === columns.length - 1
            ? Infinity
            : (centers[index] + centers[index + 1]) / 2;
        const cellItems = items
          .filter(
            (i) =>
              i.x + i.width / 2 > left &&
              i.x + i.width / 2 < right &&
              i.y > box[1] &&
              i.y < box[3],
          )
          .sort((a, b) => b.y - a.y || a.x - b.x);
        const lines: { y: number; text: string }[] = [];
        for (const item of cellItems) {
          const line = lines.find((l) => Math.abs(l.y - item.y) < 2);
          if (line) line.text += item.text;
          else lines.push({ y: item.y, text: item.text });
        }
        meals.push(
          entry(
            date,
            TYPES[label],
            lines.map((l) => l.text),
            sourceUrl,
          ),
        );
      });
    }
    return meals;
  } finally {
    await task.destroy();
  }
}

export function importCollected(
  db: DatabaseSync,
  meals: CollectedMeal[],
  cafeteriaId = CAFETERIA_ID,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const item of meals) {
      const mealId = `${cafeteriaId}:${item.date}:${item.meal}`;
      const existing = db
        .prepare(
          "SELECT id FROM meals WHERE cafeteria_id=? AND date=? AND meal_type=?",
        )
        .get(cafeteriaId, item.date, item.meal);
      const id = existing ? String(existing.id) : mealId;
      db.prepare(
        `INSERT INTO meals(id,cafeteria_id,date,meal_type,status) VALUES(?,?,?,?,?)
        ON CONFLICT(cafeteria_id,date,meal_type) DO UPDATE SET status=excluded.status`,
      ).run(id, cafeteriaId, item.date, item.meal, item.status);
      db.prepare("DELETE FROM meal_items WHERE meal_id=?").run(id);
      const seen = new Set<string>();
      let order = 0;
      for (const name of item.foods) {
        const normalized = key(name);
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        db.prepare(
          "INSERT INTO foods(id,name,normalized_name,review_status) VALUES(?,?,?,'confirmed') ON CONFLICT(normalized_name) DO NOTHING",
        ).run(randomUUID(), name, normalized);
        const food = db
          .prepare("SELECT id FROM foods WHERE normalized_name=?")
          .get(normalized)!;
        // 자동 생성 음식의 confirmed는 공식 표의 이름/날짜 파싱 검증이며, 성분 안전성 검토가 아니다.
        db.prepare(
          "INSERT INTO meal_items(id,meal_id,food_id,raw_text,sort_order) VALUES(?,?,?,?,?)",
        ).run(randomUUID(), id, food.id, name, order++);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function download(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    redirect: "error",
    headers: {
      "User-Agent": "CampusMealAlert/0.2 (student meal timetable sync)",
    },
  });
  if (!response.ok) throw new Error("학교 서버에서 자료를 가져오지 못했어요.");
  const limit = 10 * 1024 * 1024;
  if (Number(response.headers.get("content-length")) > limit)
    throw new Error("식단 자료가 너무 커요.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("빈 식단 응답이에요.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error("식단 자료가 너무 커요.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks);
}

export async function syncCnsu(db: DatabaseSync) {
  db.prepare("INSERT OR IGNORE INTO cafeterias(id,name) VALUES(?,?)").run(
    CAFETERIA_ID,
    "충남도립대학교 학생식당",
  );
  db.prepare(
    "INSERT OR IGNORE INTO sync_state(cafeteria_id,source_url) VALUES(?,?)",
  ).run(CAFETERIA_ID, SOURCE_URL);
  try {
    const html = (await download(SOURCE_URL)).toString("utf8");
    const parsed = parseHtml(html);
    const merged = new Map<string, CollectedMeal>();
    const warnings: string[] = [];
    // 최근 PDF부터 읽고, 겹치는 당주 날짜는 홈페이지의 현재 HTML을 우선한다.
    for (const pdf of [...parsed.pdfs].reverse()) {
      try {
        for (const meal of await parsePdf(
          await download(pdf.url),
          pdf.url,
          pdf.title,
        ))
          merged.set(`${meal.date}:${meal.meal}`, meal);
      } catch {
        warnings.push(`${pdf.title}: 자동 해석을 확인해야 해요.`);
      }
    }
    for (const meal of parsed.meals)
      merged.set(`${meal.date}:${meal.meal}`, meal);
    const meals = [...merged.values()].sort((a, b) =>
      `${a.date}${a.meal}`.localeCompare(`${b.date}${b.meal}`),
    );
    const hash = createHash("sha256")
      .update(JSON.stringify(meals))
      .digest("hex");
    const previous = db
      .prepare("SELECT content_hash FROM sync_state WHERE cafeteria_id=?")
      .get(CAFETERIA_ID);
    if (previous?.content_hash !== hash) importCollected(db, meals);
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE sync_state SET checked_at=?,updated_at=CASE WHEN content_hash IS NOT ? THEN ? ELSE updated_at END,content_hash=?,error=? WHERE cafeteria_id=?`,
    ).run(now, hash, now, hash, warnings.join(" ") || null, CAFETERIA_ID);
    return {
      count: meals.length,
      changed: previous?.content_hash !== hash,
      warnings,
    };
  } catch (error) {
    db.prepare(
      "UPDATE sync_state SET checked_at=?,error=? WHERE cafeteria_id=?",
    ).run(
      new Date().toISOString(),
      "학교 자료 갱신에 실패했어요. 마지막으로 저장한 식단을 표시해요.",
      CAFETERIA_ID,
    );
    throw error;
  }
}
