/**
 * Real-Time Live Weather + Tailored Chinese Dressing & Umbrella Advice for Moss V3.0.
 * Zero external dependencies; uses wttr.in JSON API with graceful fallback.
 */

const DAY_LABELS = ['今天', '明天', '后天'];

function toNumberOrNull(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function buildDressingAndUmbrellaAdvice({ tempC, feelsLikeC, minC, maxC, windKmph, condition, rainChance }) {
  const refTemp = feelsLikeC ?? tempC ?? 20;
  const spread = minC !== null && maxC !== null ? maxC - minC : 0;
  const wind = windKmph ?? 0;

  let dressingTip = '';
  if (refTemp <= 0) {
    dressingTip = '寒意很重，建议穿加厚羽绒服或防风大衣，内搭保暖毛衣，围巾手套最好也安排上。';
  } else if (refTemp <= 8) {
    dressingTip = '天气偏冷，推荐羽绒服、厚呢大衣或防风棉服，内搭卫衣/针织衫保暖。';
  } else if (refTemp <= 15) {
    dressingTip = '体感微凉，适合夹克、风衣或针织开衫叠穿长袖，早晚注意护好脖颈。';
  } else if (refTemp <= 22) {
    dressingTip = '温度很舒服，长袖衬衫、薄卫衣或 T 恤配一件轻薄外套就能轻松应对。';
  } else if (refTemp <= 28) {
    dressingTip = '天气暖和，穿透气短袖、轻薄长裤或连衣裙即可，空调房可备件薄开衫。';
  } else {
    dressingTip = '体感偏热，推荐清凉透气的棉麻或速干短袖，注意防晒补水避免中暑。';
  }

  if (spread >= 10) {
    dressingTip += `今天昼夜温差约 ${Math.round(spread)}°C，推荐洋葱式分层穿搭方便穿脱。`;
  } else if (wind >= 25) {
    dressingTip += '阵风偏大，外层尽量选防风面料。';
  }

  const desc = String(condition || '');
  const chance = Number(rainChance) || 0;
  let umbrellaTip = '';
  if (/雷|暴雨|大雨|中雨|小雨|阵雨|雨/.test(desc) || chance >= 60) {
    umbrellaTip = `降水概率较高（约 ${Math.max(chance, 60)}%），出门务必随身带雨伞，并注意路面防滑。`;
  } else if (/雪|冰雹/.test(desc)) {
    umbrellaTip = '有降雪或冰冻可能，建议带伞并穿防滑保暖鞋，通勤预留充足时间。';
  } else if (chance >= 35) {
    umbrellaTip = `今天有 ${chance}% 概率阵雨，包里塞一把轻量折叠伞更稳妥。`;
  } else if (/晴/.test(desc) && refTemp >= 25) {
    umbrellaTip = '晴朗日晒较强，无须带雨具但建议准备遮阳伞或防晒霜。';
  } else if (/雾|霾/.test(desc)) {
    umbrellaTip = '能见度一般，无需带伞，但敏感人群户外建议佩戴口罩。';
  } else {
    umbrellaTip = '降水概率低，出门基本不用带伞，适合轻松步行或通勤。';
  }

  return { dressingTip, umbrellaTip };
}

function extractDayForecast(dayObj, idx) {
  const date = String(dayObj?.date || '');
  const label = DAY_LABELS[idx] || date.slice(5) || `第${idx + 1}天`;
  const minTempC = toNumberOrNull(dayObj?.mintempC);
  const maxTempC = toNumberOrNull(dayObj?.maxtempC);
  const hourly = Array.isArray(dayObj?.hourly) ? dayObj.hourly : [];

  let maxRainChance = 0;
  let midCondition = '';
  for (const h of hourly) {
    const ch = toNumberOrNull(h?.chanceofrain);
    if (ch !== null && ch > maxRainChance) maxRainChance = ch;
    const hrTime = String(h?.time || '');
    if (hrTime === '1200' || (!midCondition && hrTime === '1500')) {
      midCondition = h?.lang_zh?.[0]?.value || h?.weatherDesc?.[0]?.value || '';
    }
  }
  if (!midCondition && hourly.length > 0) {
    const pick = hourly[Math.floor(hourly.length / 2)];
    midCondition = pick?.lang_zh?.[0]?.value || pick?.weatherDesc?.[0]?.value || '多云';
  }

  return {
    date,
    label,
    minTempC,
    maxTempC,
    condition: String(midCondition || '多云').trim(),
    rainChance: Math.round(maxRainChance),
  };
}

/**
 * Fetches real-time weather and 3-day forecast for `city` from wttr.in with 6s timeout
 * and graceful non-throwing fallback.
 */
export async function fetchLiveWeather(city = '北京') {
  const cleanCity = String(city || '北京').trim() || '北京';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const endpoint = `https://wttr.in/${encodeURIComponent(cleanCity)}?format=j1&lang=zh`;
    const resp = await fetch(endpoint, {
      headers: {
        'User-Agent': 'curl/8.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        ok: false,
        city: cleanCity,
        error: `天气服务返回状态码 HTTP ${resp.status}`,
      };
    }

    const data = await resp.json();
    const current = data?.current_condition?.[0];
    if (!current) {
      return {
        ok: false,
        city: cleanCity,
        error: '天气服务返回数据不完整',
      };
    }

    const tempC = toNumberOrNull(current.temp_C);
    const feelsLikeC = toNumberOrNull(current.FeelsLikeC) ?? tempC;
    const humidityNum = toNumberOrNull(current.humidity);
    const windKmph = toNumberOrNull(current.windspeedKmph);
    const windDir = String(current.winddir16Point || '').trim();
    const condition = String(
      current.lang_zh?.[0]?.value || current.weatherDesc?.[0]?.value || '多云'
    ).trim();

    const weatherDays = Array.isArray(data?.weather) ? data.weather.slice(0, 3) : [];
    const forecast = weatherDays.map((d, idx) => extractDayForecast(d, idx));
    const today = forecast[0] || null;

    const { dressingTip, umbrellaTip } = buildDressingAndUmbrellaAdvice({
      tempC,
      feelsLikeC,
      minC: today?.minTempC ?? null,
      maxC: today?.maxTempC ?? null,
      windKmph,
      condition,
      rainChance: today?.rainChance ?? 0,
    });

    const humidity = humidityNum !== null ? `${humidityNum}%` : '--';
    const wind = windKmph !== null ? `${windKmph} km/h${windDir ? ` ${windDir}` : ''}` : '--';

    return {
      ok: true,
      city: cleanCity,
      tempC,
      feelsLikeC,
      humidity,
      humidityNum,
      windKmph,
      wind,
      condition,
      todayMinC: today?.minTempC ?? null,
      todayMaxC: today?.maxTempC ?? null,
      rainChance: today?.rainChance ?? 0,
      forecast,
      dressingTip,
      umbrellaTip,
      observedAt: String(current.observation_time || ''),
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      city: cleanCity,
      error: isTimeout ? '天气查询超时（超过 6 秒），请稍后重试' : `天气查询暂时失败：${err?.message || '网络异常'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
