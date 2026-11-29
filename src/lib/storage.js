export function loadJsonList(key, fallback = []) {
  try {
    return JSON.parse(window.localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

export function saveJsonList(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}
