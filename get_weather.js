const { log } = require("./logging.js");

const TRIES = 2;
const WTTR_BAD = /location not found|sqlite|disk i\/o error|no space left|unknown location|we were unable to/i;
const WEATHER_CODES = {
  0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "light showers", 81: "showers", 82: "heavy showers", 85: "snow showers", 86: "snow showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail"
};

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  }
  return response.json();
}

async function fromWttr(location) {
  const response = await fetch(`https://wttr.in/${encodeURIComponent(location)}`, {
    headers: { 'User-Agent': 'curl' },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    throw new Error(`wttr.in answered ${response.status}`);
  }
  const text = await response.text();
  if (!text.trim() || WTTR_BAD.test(text.slice(0, 400))) {
    throw new Error(`wttr.in could not answer: ${text.trim().slice(0, 80) || "empty page"}`);
  }
  const cleanText = text.replace(/[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g, '');
  // Split into lines, take the first 8, and recombine them
  const firstEightLines = cleanText.split('\n').slice(0, 7).join('\n');

  return "```\n" + firstEightLines + "\n```";
}

async function findPlace(location) {
  const geo = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=${encodeURIComponent(location)}`);
  const found = geo.results?.[0];
  if (!found) {
    const missing = new Error(`no place called "${location}"`);
    missing.userMessage = `I could not find a place called "${location}".`;
    throw missing;
  }
  return found;
}

async function fromOpenMeteo(found) {
  const forecast = new URL("https://api.open-meteo.com/v1/forecast");
  forecast.searchParams.set("latitude", found.latitude);
  forecast.searchParams.set("longitude", found.longitude);
  forecast.searchParams.set("timezone", "auto");
  forecast.searchParams.set("current", "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,wind_speed_10m,weather_code");
  const data = await getJson(forecast.href);
  const now = data.current;
  if (!now || typeof now.temperature_2m !== "number") {
    throw new Error("open-meteo sent nothing useful");
  }
  const name = [...new Set([found.name, found.admin1, found.country].filter(Boolean))].join(", ");
  const lines = [
    `Weather report: ${name}`,
    "",
    WEATHER_CODES[now.weather_code] || "unknown",
    `${Math.round(now.temperature_2m)} C, feels like ${Math.round(now.apparent_temperature)} C`,
    `wind ${Math.round(now.wind_speed_10m)} km/h, humidity ${now.relative_humidity_2m}%`,
    `rain ${now.precipitation ?? 0} mm`
  ];
  return "```\n" + lines.join("\n") + "\n```";
}

async function getWeather(location = 'New York') {
  let found = null;
  try {
    found = await findPlace(location);
  } catch (error) {
    if (error.userMessage) throw error;
    log.error("weather", "Could not check the place first, trying it as typed:", error);
  }
  const query = found ? [found.name, found.country].filter(Boolean).join(", ") : location;
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    try {
      return await fromWttr(query);
    } catch (error) {
      log.error("weather", `wttr.in try ${attempt} of ${TRIES} failed:`, error);
      if (attempt < TRIES) {
        await new Promise(resolve => setTimeout(resolve, 500 * attempt));
      }
    }
  }
  log.info("weather", "Falling back to open-meteo");
  return fromOpenMeteo(found || await findPlace(location));
}

module.exports = { getWeather };
