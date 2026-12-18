/*
 * Weather data: BBC Weather (primary) and Open-Meteo (fallback), plus place
 * search. Both providers are normalised into one shape so the UI never needs
 * to know where a forecast came from:
 *
 *   { v, source, fallback, fetchedAt, placeId, utcOffsetMin, isNight,
 *     current: { tempC, tempF, feelsC, feelsF, icon, text, desc, precip, windMph, windKph,
 *                windDir, gustMph, gustKph, humidity, pressure, pressureTrend, visibility,
 *                station, observedAt },
 *     days: [{ date, maxC, maxF, minC, minF, icon, text, desc, precip, windMph, windKph,
 *              windDir, gustMph, gustKph, sunrise, sunset, uv, uvText, pollen, pollenText,
 *              pollution, pollutionText, hours: [hour...] }] }
 *
 * A forecast "day" runs 06:00 to 05:00 the next morning, as BBC Weather does.
 *
 * Endpoints (no API keys):
 *   BBC forecast     https://weather-broker-cdn.api.bbci.co.uk/en/forecast/aggregated/{geonamesId}
 *   BBC observation  https://weather-broker-cdn.api.bbci.co.uk/en/observation/{geonamesId}
 *   Open-Meteo       https://api.open-meteo.com/v1/forecast
 *   Place search     https://geocoding-api.open-meteo.com/v1/search  (GeoNames ids, same ids BBC uses)
 */
(function (WX) {
  'use strict';

  var U = WX.util;
  var isNum = U.isNum, pick = U.pick;

  var DATA_VERSION = 2;
  var BBC_BASE = 'https://weather-broker-cdn.api.bbci.co.uk/en/';
  var OM_FORECAST = 'https://api.open-meteo.com/v1/forecast';
  var OM_GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';

  /* -------------------------------------------------------------- helpers */

  // Open-Meteo's certificate chains to ISRG Root X1 (Let's Encrypt), which
  // some older TV firmware does not trust, while the same API is also served
  // over plain HTTP. When the secure request cannot connect at all (not a
  // timeout or an HTTP error), retry once over HTTP and stay on it for the
  // session. The BBC feed chains to an older root and needs no fallback.
  var omPlainHttp = false;

  function omGet(url, opts) {
    var plain = url.replace(/^https:/, 'http:');
    var first = omPlainHttp ? plain : url, second = omPlainHttp ? url : plain;
    return U.getJSON(first, opts).catch(function (err) {
      if (!err || err.status !== 0 || err.timeout || navigator.onLine === false) throw err;
      return U.getJSON(second, opts).then(function (j) {
        omPlainHttp = second === plain;
        return j;
      }, function () { throw err; });
    });
  }

  function nums(list, field) {
    return list.map(function (x) { return x[field]; }).filter(isNum);
  }
  function maxOf(arr) { return arr.length ? Math.max.apply(null, arr) : null; }
  function minOf(arr) { return arr.length ? Math.min.apply(null, arr) : null; }
  function at(arr, i) { return arr && i < arr.length ? arr[i] : null; }
  function toMph(kph) { return isNum(kph) ? kph / 1.609344 : null; }
  function cToF(c) { return isNum(c) ? U.cToF(c) : null; }
  function round(v) { return isNum(v) ? Math.round(v) : null; }

  function validDir(d) {
    return d && /^[NESW]{1,3}$/.test(String(d)) ? String(d) : null;
  }

  function dominantDir(hours) {
    var counts = {}, best = null, bestN = 0;
    hours.forEach(function (h) {
      if (!h.windDir) return;
      counts[h.windDir] = (counts[h.windDir] || 0) + 1;
      if (counts[h.windDir] > bestN) { bestN = counts[h.windDir]; best = h.windDir; }
    });
    return best;
  }

  function sentence(text) {
    var s = String(text || '').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function describe(text, mph) {
    var wind = U.windPhrase(mph);
    return sentence(text) + (wind ? ' and ' + wind : '');
  }

  function offsetFromIso(iso) {
    var m = /([+-])(\d\d):?(\d\d)$/.exec(String(iso || ''));
    if (m) return (m[1] === '-' ? -1 : 1) * ((+m[2]) * 60 + (+m[3]));
    return /Z$/.test(String(iso || '')) ? 0 : null;
  }

  /* ------------------------------------------------------------------ BBC */

  function bbcHour(r) {
    return {
      d: r.localDate,
      t: String(r.timeslot || '').slice(0, 5),
      tempC: r.temperatureC, tempF: r.temperatureF,
      feelsC: r.feelsLikeTemperatureC, feelsF: r.feelsLikeTemperatureF,
      icon: WX.icons.fromBBC(r.weatherType, r.weatherTypeText),
      text: r.weatherTypeText || '',
      desc: r.enhancedWeatherDescription || '',
      precip: r.precipitationProbabilityInPercent,
      windMph: r.windSpeedMph, windKph: r.windSpeedKph,
      windDir: validDir(r.windDirectionAbbreviation || r.windDirection),
      gustMph: r.gustSpeedMph, gustKph: r.gustSpeedKph,
      humidity: r.humidity,
      pressure: r.pressure,
      visibility: r.visibility || null
    };
  }

  function bbcDay(f) {
    var s = (f.summary && f.summary.report) || {};
    var hours = ((f.detailed && f.detailed.reports) || []).map(bbcHour);
    return {
      date: s.localDate || (hours[0] && hours[0].d),
      maxC: pick(s.maxTempC, maxOf(nums(hours, 'tempC'))),
      maxF: pick(s.maxTempF, maxOf(nums(hours, 'tempF'))),
      minC: pick(s.minTempC, minOf(nums(hours, 'tempC'))),
      minF: pick(s.minTempF, minOf(nums(hours, 'tempF'))),
      icon: WX.icons.fromBBC(s.weatherType, s.weatherTypeText),
      text: s.weatherTypeText || '',
      desc: s.enhancedWeatherDescription || '',
      precip: s.precipitationProbabilityInPercent,
      windMph: s.windSpeedMph, windKph: s.windSpeedKph,
      windDir: validDir(s.windDirectionAbbreviation) || dominantDir(hours),
      gustMph: pick(s.gustSpeedMph, maxOf(nums(hours, 'gustMph'))),
      gustKph: pick(s.gustSpeedKph, maxOf(nums(hours, 'gustKph'))),
      sunrise: s.sunrise || null,
      sunset: s.sunset || null,
      uv: s.uvIndex,
      uvText: s.uvIndexText || U.uvBand(s.uvIndex),
      pollen: s.pollenIndex, pollenText: s.pollenIndexText || null,
      pollution: s.pollutionIndex, pollutionText: s.pollutionIndexText || null,
      hours: hours
    };
  }

  // BBC station names come in upper case and cut at 20 characters
  // ("BRADFORD AUTOMATIC W"): drop the cut-off last word and the
  // "automatic weather station" boilerplate.
  function stationName(raw) {
    raw = String(raw || '').trim();
    var words = raw.split(/\s+/);
    if (raw.length >= 20 && words.length > 1) words.pop();
    while (words.length > 1 && /^(automatic|auto|aws|ws|weather|station|w|s)$/i.test(words[words.length - 1])) words.pop();
    return U.titleCase(words.join(' '));
  }

  function bbcNormalize(fc, ob, place) {
    if (!fc || !fc.forecasts || !fc.forecasts.length) throw new Error('BBC Weather sent no forecast');
    var days = fc.forecasts.map(bbcDay).filter(function (d) { return !!d.date; });
    var first = (days[0] && days[0].hours[0]) || {};

    // The observation comes from the nearest weather station. Use it only
    // when it is recent and has a temperature.
    var obs = ob && ob.observations && ob.observations[0];
    var obsTime = obs ? Date.parse(obs.updateTimestamp) : NaN;
    var obsOk = !!(obs && obs.temperature && isNum(obs.temperature.C) &&
      isFinite(obsTime) && Date.now() - obsTime < 3 * 3600 * 1000);
    var wind = (obsOk && obs.wind) || {};

    var current = {
      tempC: obsOk ? obs.temperature.C : first.tempC,
      tempF: obsOk ? obs.temperature.F : first.tempF,
      feelsC: first.feelsC, feelsF: first.feelsF,
      icon: first.icon, text: first.text, desc: first.desc,
      precip: first.precip,
      windMph: pick(wind.windSpeedMph, first.windMph),
      windKph: pick(wind.windSpeedKph, first.windKph),
      windDir: validDir(wind.windDirectionAbbreviation) || first.windDir,
      gustMph: first.gustMph, gustKph: first.gustKph,
      humidity: pick(obsOk ? obs.humidityPercent : null, first.humidity),
      pressure: pick(obsOk ? obs.pressureMb : null, first.pressure),
      pressureTrend: obsOk ? (obs.pressureDirection || null) : null,
      visibility: pick(obsOk ? obs.visibility : null, first.visibility),
      station: obsOk && ob.station && ob.station.name ? { name: stationName(ob.station.name) } : null,
      observedAt: obsOk ? (obs.localTime || null) : null
    };

    return {
      v: DATA_VERSION,
      source: 'bbc',
      placeId: place.id,
      issued: fc.issueDate || null,
      utcOffsetMin: obs ? offsetFromIso(obs.updateTimestamp) : null,
      isNight: typeof fc.isNight === 'boolean' ? fc.isNight : null,
      current: current,
      days: days
    };
  }

  function bbcFetch(place) {
    if (!/^\d+$/.test(String(place.id))) return Promise.reject(new Error('Not a BBC location'));
    var id = encodeURIComponent(place.id);
    return Promise.all([
      U.getJSON(BBC_BASE + 'forecast/aggregated/' + id, { timeout: 15000 }),
      U.getJSON(BBC_BASE + 'observation/' + id, { timeout: 8000, acceptedRetries: 2 })
        .then(null, function () { return null; })
    ]).then(function (res) { return bbcNormalize(res[0], res[1], place); });
  }

  /* ----------------------------------------------------------- Open-Meteo */

  var OM_QUERY =
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,pressure_msl,' +
    'wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility' +
    '&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,' +
    'wind_direction_10m,wind_gusts_10m,relative_humidity_2m,pressure_msl,visibility,is_day' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,' +
    'precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant' +
    '&timezone=auto&forecast_days=10&wind_speed_unit=kmh';

  function omNormalize(j, place) {
    var H = j.hourly || {}, D = j.daily || {}, C = j.current || {};
    var nowKey = String(C.time || '').slice(0, 13) + ':00';

    var hours = (H.time || []).map(function (time, i) {
      var isDay = at(H.is_day, i) !== 0;
      var c = WX.icons.fromWMO(at(H.weather_code, i), isDay);
      var kph = at(H.wind_speed_10m, i), gust = at(H.wind_gusts_10m, i);
      var tC = at(H.temperature_2m, i), fC = at(H.apparent_temperature, i);
      return {
        d: time.slice(0, 10), t: time.slice(11, 16),
        tempC: tC, tempF: cToF(tC), feelsC: fC, feelsF: cToF(fC),
        icon: c.icon, text: c.text, desc: describe(c.text, toMph(kph)),
        precip: at(H.precipitation_probability, i),
        windMph: toMph(kph), windKph: kph,
        windDir: U.degToCompass(at(H.wind_direction_10m, i)),
        gustMph: toMph(gust), gustKph: gust,
        humidity: at(H.relative_humidity_2m, i),
        pressure: round(at(H.pressure_msl, i)),
        visibility: U.visibilityText(at(H.visibility, i))
      };
    }).filter(function (h) { return h.d + 'T' + h.t >= nowKey; });

    // Bucket hours into 06:00-05:00 forecast days.
    var groups = {};
    hours.forEach(function (h) {
      var key = U.slotMins(h.t) < 360 ? U.addDays(h.d, -1) : h.d;
      (groups[key] = groups[key] || []).push(h);
    });

    var days = (D.time || []).map(function (date, i) {
      var c = WX.icons.fromWMO(at(D.weather_code, i), true);
      var kph = at(D.wind_speed_10m_max, i), gust = at(D.wind_gusts_10m_max, i);
      var maxC = at(D.temperature_2m_max, i), minC = at(D.temperature_2m_min, i);
      var uv = at(D.uv_index_max, i);
      var hrs = groups[date] || [];
      if (i === 0) hrs = (groups[U.addDays(date, -1)] || []).concat(hrs);
      return {
        date: date,
        maxC: maxC, maxF: cToF(maxC), minC: minC, minF: cToF(minC),
        icon: c.icon, text: c.text, desc: describe(c.text, toMph(kph)),
        precip: at(D.precipitation_probability_max, i),
        windMph: toMph(kph), windKph: kph,
        windDir: U.degToCompass(at(D.wind_direction_10m_dominant, i)),
        gustMph: toMph(gust), gustKph: gust,
        sunrise: String(at(D.sunrise, i) || '').slice(11, 16) || null,
        sunset: String(at(D.sunset, i) || '').slice(11, 16) || null,
        uv: round(uv), uvText: U.uvBand(uv),
        pollen: null, pollenText: null, pollution: null, pollutionText: null,
        hours: hrs
      };
    });

    var isDayNow = C.is_day !== 0;
    var cc = WX.icons.fromWMO(C.weather_code, isDayNow);
    var nowHour = hours[0] || {};
    var current = {
      tempC: C.temperature_2m, tempF: cToF(C.temperature_2m),
      feelsC: C.apparent_temperature, feelsF: cToF(C.apparent_temperature),
      icon: cc.icon, text: cc.text, desc: describe(cc.text, toMph(C.wind_speed_10m)),
      precip: nowHour.precip,
      windMph: toMph(C.wind_speed_10m), windKph: C.wind_speed_10m,
      windDir: U.degToCompass(C.wind_direction_10m),
      gustMph: toMph(C.wind_gusts_10m), gustKph: C.wind_gusts_10m,
      humidity: C.relative_humidity_2m,
      pressure: round(C.pressure_msl), pressureTrend: null,
      visibility: U.visibilityText(C.visibility),
      station: null,
      observedAt: String(C.time || '').slice(11, 16) || null
    };

    if (!days.length) throw new Error('Open-Meteo sent no forecast');
    return {
      v: DATA_VERSION,
      source: 'openmeteo',
      placeId: place.id,
      issued: null,
      utcOffsetMin: isNum(j.utc_offset_seconds) ? j.utc_offset_seconds / 60 : null,
      isNight: !isDayNow,
      current: current,
      days: days
    };
  }

  function omFetch(place) {
    if (!isNum(place.lat) || !isNum(place.lon)) return Promise.reject(new Error('Place has no coordinates'));
    var url = OM_FORECAST + '?latitude=' + place.lat + '&longitude=' + place.lon + OM_QUERY;
    return omGet(url, { timeout: 15000, acceptedRetries: 0 }).then(function (j) { return omNormalize(j, place); });
  }

  /* ------------------------------------------------------------- loading */

  var PROVIDERS = {
    bbc: { name: 'BBC Weather', fetch: bbcFetch },
    openmeteo: { name: 'Open-Meteo', fetch: omFetch }
  };

  // Try the preferred provider, then the other one.
  function load(place, source) {
    var order = source === 'openmeteo' ? ['openmeteo', 'bbc'] : ['bbc', 'openmeteo'];
    var firstError = null;

    function attempt(i) {
      if (i >= order.length) return Promise.reject(firstError || new Error('No weather provider answered'));
      return PROVIDERS[order[i]].fetch(place).then(function (data) {
        data.fallback = i > 0;
        data.fetchedAt = Date.now();
        return data;
      }, function (err) {
        if (!firstError) firstError = err;
        return attempt(i + 1);
      });
    }

    return attempt(0);
  }

  /* --------------------------------------------------------- place search */

  function round4(v) { return Math.round(v * 10000) / 10000; }

  function search(query) {
    var q = String(query || '').replace(/\s+/g, ' ').trim();
    if (q.length < 2) return Promise.resolve([]);
    var url = OM_GEOCODE + '?name=' + encodeURIComponent(q) + '&count=12&language=en&format=json';
    return omGet(url, { timeout: 12000, acceptedRetries: 0 }).then(function (j) {
      var seen = {};
      return (j.results || []).filter(function (r) {
        if (!r || r.id == null || !isNum(r.latitude) || !isNum(r.longitude) || seen[r.id]) return false;
        seen[r.id] = true;
        return true;
      }).slice(0, 8).map(function (r) {
        return {
          id: String(r.id),
          name: r.name,
          district: r.admin2 && r.admin2 !== r.name ? r.admin2 : '',
          admin: r.admin1 && r.admin1 !== r.name ? r.admin1 : '',
          country: r.country || r.country_code || '',
          cc: r.country_code || '',
          lat: round4(r.latitude),
          lon: round4(r.longitude),
          tz: r.timezone || ''
        };
      });
    });
  }

  function subtitle(place) {
    var parts = [];
    [place.district, place.admin, place.country].forEach(function (p) {
      if (p && parts.indexOf(p) < 0) parts.push(p);
    });
    return parts.join(', ');
  }

  WX.weather = {
    DATA_VERSION: DATA_VERSION,
    PROVIDERS: PROVIDERS,
    load: load,
    search: search,
    subtitle: subtitle
  };
})(window.WX);
