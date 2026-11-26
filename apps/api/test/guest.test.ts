/**
 * 暫時帳號（D-056）：還沒登入就先寫信。
 * - 只能寫信；去郵局、寄信、收信、帳號設定都要先登入
 * - 登入時：信箱沒註冊過 → 暫時帳號補上信箱；已經有帳號 → 信搬過去，原本書桌上的收進抽屜
 * - 登入信記得是哪個暫時帳號要求的，換裝置點連結也接得起來
 * - 3 天沒登入就清掉，連同信與上傳的檔案
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  attachments,
  blobs,
  letters,
  sessions,
  users,
} from "../src/db/schema.ts";
import { GUEST_TTL_MS, purgeGuests } from "../src/services/jobs.ts";
import { json, makeApp, type TestApp } from "./helpers.ts";

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(() => t.close());

/** 開一個暫時帳號，回傳 cookie 與帳號 */
async function guest() {
  const r = await t.req("POST", "/auth/guest");
  expect(r.statusCode).toBe(200);
  const c = r.cookies.find((x) => x.name === "mx_session")!;
  return {
    cookie: `mx_session=${c.value}`,
    user: json(r).user as { id: string; email: string; guest?: boolean },
  };
}

/** 暫時帳號寫一封信（落子無悔：每個字立刻存進後端） */
async function write(cookie: string, text: string) {
  const r = await t.req("POST", "/letters", cookie, {
    env: { toName: "小雯" },
  });
  expect(r.statusCode).toBe(201);
  const L = json(r);
  expect(
    (await t.req("POST", `/letters/${L.id}/sheet/chars`, cookie, { text }))
      .statusCode,
  ).toBe(201);
  return L.id as string;
}

/** 用某個 cookie 要求登入信，再（可以用別的裝置）點連結；回傳點連結那一邊的 cookie */
async function loginFrom(cookie: string | undefined, email: string) {
  expect(
    (await t.req("POST", "/auth/magic-link", cookie, { email })).statusCode,
  ).toBe(202);
  const token = ((await t.outbox(email)).at(-1)!.meta as { token: string })
    .token;
  const v = await t.req("POST", "/auth/verify", undefined, { token });
  expect(v.statusCode).toBe(200);
  return {
    cookie: `mx_session=${v.cookies.find((x) => x.name === "mx_session")!.value}`,
    user: json(v).user as { id: string; email: string; guest?: boolean },
  };
}

const textOf = (L: { sheet: { chars: { c: string }[] } }) =>
  L.sheet.chars.map((c) => c.c).join("");

describe("暫時帳號", () => {
  it("可以寫信；去郵局、追蹤、收信、帳號設定都被擋下來", async () => {
    const g = await guest();
    expect(g.user.guest).toBe(true);
    expect(g.user.email).toBe(`guest:${g.user.id}`);
    expect(json(await t.req("GET", "/me", g.cookie)).user.guest).toBe(true);

    const id = await write(g.cookie, "還沒登入先寫");
    const L = json(await t.req("GET", `/letters/${id}`, g.cookie));
    expect(textOf(L)).toBe("還沒登入先寫");
    // 寄件人信箱先空著，不會把 guest:… 當成信箱存進去
    expect(L.env.fromEmail).toBe("");

    for (const [m, u, b] of [
      [
        "POST",
        `/letters/${id}/trip`,
        { place: "box", mode: "walk", box: "green" },
      ],
      ["GET", "/shipments"],
      ["GET", "/inbox"],
      ["GET", "/me/prefs"],
    ] as [string, string, unknown?][]) {
      const r = await t.req(m, u, g.cookie, b);
      expect(r.statusCode, u).toBe(403);
      expect(json(r).error.code).toBe("LOGIN_REQUIRED");
    }
  });

  it("已經有登入狀態再要暫時帳號：沿用原本的，不會多開", async () => {
    const g = await guest();
    const again = await t.req("POST", "/auth/guest", g.cookie);
    expect(json(again).user.id).toBe(g.user.id);
    expect(again.cookies.find((x) => x.name === "mx_session")).toBeUndefined();
    const me = await t.login("old-member@example.com");
    const r = json(await t.req("POST", "/auth/guest", me));
    expect(r.user.email).toBe("old-member@example.com");
    expect(r.user.guest).toBeUndefined();
  });

  it("信箱沒註冊過：暫時帳號補上信箱變成正式帳號，信還在，原本的瀏覽器也變成登入", async () => {
    const g = await guest();
    const id = await write(g.cookie, "第一次來");
    // 用電腦寫、用手機點登入信：點連結的那一邊沒有暫時帳號的 cookie
    const phone = await loginFrom(g.cookie, "new-here@example.com");
    expect(phone.user.id).toBe(g.user.id);
    expect(phone.user.email).toBe("new-here@example.com");
    expect(phone.user.guest).toBeUndefined();

    for (const c of [phone.cookie, g.cookie]) {
      const me = json(await t.req("GET", "/me", c));
      expect(me.user.email).toBe("new-here@example.com");
      const L = json(await t.req("GET", `/letters/${id}`, c));
      expect(textOf(L)).toBe("第一次來");
      expect(L.env.fromEmail).toBe("new-here@example.com");
    }
    // 現在可以去郵局了
    expect(
      (
        await t.req("POST", `/letters/${id}/trip`, g.cookie, {
          place: "box",
          mode: "walk",
          box: "green",
        })
      ).statusCode,
    ).toBe(201);
    // 原本瀏覽器的登入期限從 3 天延長成一般的 30 天
    const ss = await t.h.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, g.user.id));
    expect(Math.min(...ss.map((s) => s.expiresAt.getTime()))).toBeGreaterThan(
      Date.now() + 29 * 86400_000,
    );
  });

  it("信箱已經有帳號：剛寫的留在書桌，原本書桌上那封收進抽屜，兩封都在；暫時帳號刪掉", async () => {
    const email = "has-account@example.com";
    const me = await t.login(email);
    const oldId = await write(me, "以前寫到一半");

    const g = await guest();
    const newId = await write(g.cookie, "這次先寫再登入");
    const after = await loginFrom(g.cookie, email);
    expect(after.user.email).toBe(email);
    expect(after.user.id).not.toBe(g.user.id);

    const drafting = json(
      await t.req("GET", "/letters?status=drafting", after.cookie),
    ).letters;
    expect(drafting.map((l: { id: string }) => l.id)).toEqual([newId]);
    expect(textOf(drafting[0])).toBe("這次先寫再登入");
    expect(drafting[0].env.fromEmail).toBe(email);
    const shelved = json(
      await t.req("GET", "/letters?status=shelved", after.cookie),
    ).letters;
    expect(shelved.map((l: { id: string }) => l.id)).toEqual([oldId]);
    expect(textOf(shelved[0])).toBe("以前寫到一半");

    // 暫時帳號沒了；原本瀏覽器拿著的 cookie 現在是正式帳號
    expect(
      await t.h.db.select().from(users).where(eq(users.id, g.user.id)),
    ).toHaveLength(0);
    expect(json(await t.req("GET", "/me", g.cookie)).user.email).toBe(email);
    // 搬過來的信照樣能繼續寫（信紙也跟著換了主人）
    expect(
      (
        await t.req("POST", `/letters/${newId}/sheet/chars`, g.cookie, {
          text: "。",
        })
      ).statusCode,
    ).toBe(201);
  });

  it("信箱已經有帳號、暫時帳號什麼都沒寫：原本書桌上的信不動", async () => {
    const email = "nothing-written@example.com";
    const me = await t.login(email);
    const oldId = await write(me, "原本的");
    const g = await guest();
    expect((await t.req("POST", "/letters", g.cookie, {})).statusCode).toBe(
      201,
    ); // 開了一張空白的
    const after = await loginFrom(g.cookie, email);
    const all = json(await t.req("GET", "/letters", after.cookie)).letters;
    expect(
      all.map((l: { id: string; status: string }) => [l.id, l.status]),
    ).toEqual([[oldId, "drafting"]]);
  });

  it("原帳號的信正帶去郵局（動不了）：剛寫的改收進抽屜，路上那封不受影響", async () => {
    const email = "on-the-way@example.com";
    const me = await t.login(email);
    const r = await t.req("POST", "/letters", me, {
      env: {
        fromName: "阿哲",
        fromAddr: "臺北市大安區",
        toName: "小雯",
        toEmail: "wen@example.org",
        toAddr: "臺南市東區",
      },
    });
    const tripId = json(r).id as string;
    await t.req("POST", `/letters/${tripId}/sheet/chars`, me, { text: "路上" });
    expect(
      (
        await t.req("POST", `/letters/${tripId}/trip`, me, {
          place: "box",
          mode: "walk",
          box: "green",
        })
      ).statusCode,
    ).toBe(201);

    const g = await guest();
    const newId = await write(g.cookie, "另外寫的");
    const after = await loginFrom(g.cookie, email);
    expect(
      json(
        await t.req("GET", "/letters?status=drafting", after.cookie),
      ).letters.map((l: { id: string }) => l.id),
    ).toEqual([tripId]);
    expect(
      json(
        await t.req("GET", "/letters?status=shelved", after.cookie),
      ).letters.map((l: { id: string }) => l.id),
    ).toEqual([newId]);
  });

  it("沒有暫時帳號的一般登入不受影響", async () => {
    const a = await loginFrom(undefined, "plain@example.com");
    expect(a.user.email).toBe("plain@example.com");
    expect(a.user.guest).toBeUndefined();
  });

  it("3 天沒登入就清掉：帳號、信、上傳的檔案內容都刪；沒滿 3 天的與正式帳號不動", async () => {
    // 正式環境檔案存在資料庫（STORAGE=db），清理時要連檔案內容一起刪；這個測試另外開一個這樣設定的 App
    const shared = t;
    t = await makeApp("2026-10-14T10:00", { storage: "db" });
    const oldG = await guest();
    const oldLetter = await write(oldG.cookie, "沒人認領");
    try {
      const boundary = "x-guest-test";
      const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
      const payload = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        png,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const up = await t.app.inject({
        method: "POST",
        url: `/letters/${oldLetter}/attachments`,
        headers: {
          cookie: oldG.cookie,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload,
      });
      expect(up.statusCode).toBe(201);
      const att = (
        await t.h.db
          .select()
          .from(attachments)
          .where(eq(attachments.userId, oldG.user.id))
      )[0]!;
      expect(
        await t.h.db
          .select({ k: blobs.key })
          .from(blobs)
          .where(eq(blobs.key, att.path)),
      ).toHaveLength(1);

      const freshG = await guest();
      const freshLetter = await write(freshG.cookie, "剛寫的");
      const member = await t.login("keeps@example.com");
      const memberLetter = await write(member, "正式帳號的信");

      // 把舊的那個暫時帳號的建立時間往前推到 3 天又 1 分鐘前
      await t.h.db
        .update(users)
        .set({ createdAt: new Date(Date.now() - GUEST_TTL_MS - 60_000) })
        .where(eq(users.id, oldG.user.id));
      expect(await purgeGuests(t.app.ctx)).toBe(1);

      expect(
        await t.h.db.select().from(users).where(eq(users.id, oldG.user.id)),
      ).toHaveLength(0);
      expect(
        await t.h.db.select().from(letters).where(eq(letters.id, oldLetter)),
      ).toHaveLength(0);
      expect(
        await t.h.db
          .select({ k: blobs.key })
          .from(blobs)
          .where(eq(blobs.key, att.path)),
      ).toHaveLength(0);
      expect((await t.req("GET", "/me", oldG.cookie)).statusCode).toBe(401);

      expect(
        textOf(
          json(await t.req("GET", `/letters/${freshLetter}`, freshG.cookie)),
        ),
      ).toBe("剛寫的");
      expect(
        textOf(json(await t.req("GET", `/letters/${memberLetter}`, member))),
      ).toBe("正式帳號的信");
    } finally {
      await t.close();
      t = shared;
    }
  });

  it("管理頁：使用者數字與名單只算正式帳號，暫時帳號另外一個數字", async () => {
    const t2 = await makeApp("2026-10-14T10:00", {
      adminEmails: ["boss@example.com"],
    });
    try {
      const boss = await t2.login("boss@example.com");
      await t2.req("POST", "/auth/guest");
      await t2.req("POST", "/auth/guest");
      const s = json(await t2.req("GET", "/admin/stats", boss));
      expect(s.users.total).toBe(1);
      expect(s.users.guests).toBe(2);
      const list = json(await t2.req("GET", "/admin/users", boss)).users;
      expect(list.map((u: { email: string }) => u.email)).toEqual([
        "boss@example.com",
      ]);
    } finally {
      await t2.close();
    }
  });
});
