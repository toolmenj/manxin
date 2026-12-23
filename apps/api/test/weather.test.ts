/** 中央氣象署一週預報（D-022）：容錯解析、縣市對應、失敗退回模擬天氣 */
import { mockWeatherOf, taipei } from '@manxin/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draft, json, makeApp, sendLetter } from './helpers.ts';
import { CWA_COUNTIES, CwaWeather, kindOfText, kindOfWmo, OpenMeteoWeather, parseCwaWeek, toCounty } from '../src/services/weather.ts';

/** 新版欄位（PascalCase） */
const pascal = {
  success: 'true',
  records: {
    Locations: [
      {
        Location: [
          {
            LocationName: '臺南市',
            WeatherElement: [
              {
                ElementName: '天氣現象',
                Time: [
                  { StartTime: '2026-10-15T06:00:00+08:00', EndTime: '2026-10-15T18:00:00+08:00', ElementValue: [{ Weather: '多雲', WeatherCode: '04' }] },
                  { StartTime: '2026-10-15T18:00:00+08:00', EndTime: '2026-10-16T06:00:00+08:00', ElementValue: [{ Weather: '多雲短暫陣雨', WeatherCode: '08' }] },
                  { StartTime: '2026-10-16T06:00:00+08:00', EndTime: '2026-10-16T18:00:00+08:00', ElementValue: [{ Weather: '晴', WeatherCode: '01' }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};
/** 舊版欄位（camelCase） */
const camel = {
  records: {
    locations: [
      {
        location: [
          {
            locationName: '臺北市',
            weatherElement: [
              { elementName: 'Wx', time: [{ startTime: '2026-10-17 06:00:00', elementValue: [{ value: '陰時多雲短暫雨', measures: '' }] }] },
            ],
          },
        ],
      },
    ],
  },
};

describe('中央氣象署天氣', () => {
  it('新舊兩種欄位寫法都讀得到；同一天取最壞的時段', () => {
    expect(parseCwaWeek(pascal, '臺南市')).toEqual({ '2026-10-15': 'rain', '2026-10-16': 'clear' });
    expect(parseCwaWeek(camel, '臺北市')).toEqual({ '2026-10-17': 'rain' });
    expect(parseCwaWeek(pascal, '臺北市')).toEqual({});
  });

  it('天氣文字對應', () => {
    expect(kindOfText('午後短暫雷陣雨')).toBe('rain');
    expect(kindOfText('陰有雨或雪')).toBe('snow');
    expect(kindOfText('晴時多雲')).toBe('clear');
  });

  it('地址對應到縣市', () => {
    expect(toCounty('台南市東區')).toBe('臺南市');
    expect(toCounty('臺北')).toBe('臺北市');
    expect(toCounty('example.org')).toBeNull();
  });

  it('預報裡有的日子用預報，超過一週用模擬天氣；同一個縣市只問一次', async () => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      return new Response(JSON.stringify(pascal), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const w = new CwaWeather('KEY', undefined, fake);
    const f = await w.prepare('臺南市東區');
    expect(f(taipei('2026-10-15T00:00'), '臺南')).toBe('rain');
    expect(f(taipei('2026-10-16T00:00'), '臺南')).toBe('clear');
    const far = taipei('2026-11-30T00:00');
    expect(f(far, '臺南')).toBe(mockWeatherOf(far, '臺南'));
    await w.prepare('臺南市北區');
    expect(calls).toBe(1);
  });

  it('沒有授權碼、認不出縣市、API 掛掉、格式看不懂：都退回模擬天氣，不會讓寄信失敗', async () => {
    const boom = (async () => {
      throw new Error('timeout');
    }) as unknown as typeof fetch;
    const weird = (async () => new Response('{"hello":1}', { status: 200 })) as unknown as typeof fetch;
    const warns: string[] = [];
    const log = { warn: (_o: object, m: string) => void warns.push(m) };
    expect(await new CwaWeather(undefined).prepare('臺南市')).toBe(mockWeatherOf);
    expect(await new CwaWeather('KEY', log, boom).prepare('火星')).toBe(mockWeatherOf);
    expect(await new CwaWeather('KEY', log, boom).prepare('臺南市')).toBe(mockWeatherOf);
    expect(await new CwaWeather('KEY', log, weird).prepare('臺南市')).toBe(mockWeatherOf);
    expect(warns).toHaveLength(2);
  });
});

describe('Open-Meteo 天氣', () => {
  // 2026-12-23 實際回傳的格式
  const body = { timezone: 'Asia/Taipei', daily_units: { time: 'iso8601', weather_code: 'wmo code' }, daily: { time: ['2026-12-23', '2026-12-24', '2026-12-25'], weather_code: [51, 2, 73] } };
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

  it('天氣代碼對應：霧以下算晴，毛毛雨以上算雨，71～77、85、86 是雪', () => {
    expect([0, 3, 48, 51, 65, 71, 77, 80, 82, 85, 86, 95, 99].map(kindOfWmo)).toEqual(
      ['clear', 'clear', 'clear', 'rain', 'rain', 'snow', 'snow', 'rain', 'rain', 'snow', 'snow', 'rain', 'rain'],
    );
  });

  it('只送縣市座標、不送地址；預報外的日子用模擬天氣；同一個縣市只問一次', async () => {
    const urls: string[] = [];
    const w = new OpenMeteoWeather(undefined, (async (u: URL) => (urls.push(decodeURIComponent(String(u))), reply(body))) as unknown as typeof fetch);
    const f = await w.prepare('台南市東區林森路一段 1 號');
    expect(['2026-12-23', '2026-12-24', '2026-12-25'].map((d) => f(taipei(d + 'T00:00'), '臺南'))).toEqual(['rain', 'clear', 'snow']);
    const far = taipei('2027-02-01T00:00');
    expect(f(far, '臺南')).toBe(mockWeatherOf(far, '臺南'));
    await w.prepare('臺南');
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('latitude=22.99&longitude=120.21');
    expect(urls[0]).not.toMatch(/南|林森/);
  });

  it('22 個縣市都查得到', async () => {
    let n = 0;
    const w = new OpenMeteoWeather(undefined, (async () => (n++, reply(body))) as unknown as typeof fetch);
    for (const c of CWA_COUNTIES) expect(await w.prepare(c)).not.toBe(mockWeatherOf);
    expect(n).toBe(CWA_COUNTIES.length);
  });

  it('連不上、被限流、格式不對、認不出縣市：都退回模擬天氣', async () => {
    const warns: string[] = [];
    const log = { warn: (_o: object, m: string) => void warns.push(m) };
    const boom = (async () => { throw new Error('timeout'); }) as unknown as typeof fetch;
    for (const f of [boom, (async () => reply({}, 429)) as unknown as typeof fetch, (async () => reply({ hello: 1 })) as unknown as typeof fetch])
      expect(await new OpenMeteoWeather(log, f).prepare('臺南市')).toBe(mockWeatherOf);
    expect(warns).toHaveLength(3);
    expect(await new OpenMeteoWeather(log, boom).prepare('example.org')).toBe(mockWeatherOf);
    expect(warns).toHaveLength(3);
  });
});

describe('寄信用到真實天氣', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('整段都下雨：延遲算進去、追蹤頁標出來源；連不上時照樣寄得出去、不標來源', async () => {
    const time = Array.from({ length: 16 }, (_, i) => new Date(Date.UTC(2026, 9, 14 + i)).toISOString().slice(0, 10));
    for (const ok of [true, false]) {
      vi.stubGlobal('fetch', async () => {
        if (!ok) throw new Error('offline');
        return new Response(JSON.stringify({ daily: { time, weather_code: time.map(() => 63) } }));
      });
      const t = await makeApp('2026-10-14T10:00', { weatherProvider: 'open-meteo' });
      try {
        const c = await t.login('zhe@example.com');
        const no = await sendLetter(t, c, await draft(t, c));
        t.advance(20 * 86400_000);
        const s = json(await t.req('GET', `/shipments/${no}`, c));
        expect(s.weatherBy).toBe(ok ? 'open-meteo' : undefined);
        if (ok) expect(s.calc.wDelay).toBeGreaterThanOrEqual((s.calc.base + 1) * 2 * 3600_000);
      } finally {
        await t.close();
      }
    }
  });
});
