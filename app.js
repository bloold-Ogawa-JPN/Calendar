const STORAGE_KEY = "koyomi-events-v1";
const CATEGORY_LABELS = {
  work: "仕事",
  personal: "プライベート",
  health: "健康",
  family: "家族",
};
const holidayCache = new Map();

const monthLabel = document.querySelector("#month-label");
const daysGrid = document.querySelector("#days-grid");
const calendarCard = document.querySelector(".calendar-card");
const agendaHeading = document.querySelector("#agenda-heading");
const agendaList = document.querySelector("#agenda-list");
const eventCount = document.querySelector("#event-count");
const eventDialog = document.querySelector("#event-dialog");
const eventForm = document.querySelector("#event-form");
const formError = document.querySelector("#form-error");
const toast = document.querySelector("#toast");
const deleteButton = document.querySelector("#delete-event-button");

let selectedDate = startOfDay(new Date());
let visibleMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
let events = loadEvents();
let editingId = null;
let toastTimeout;
let swipeStart = null;
let suppressCalendarClickUntil = 0;

document.querySelector("#previous-month").addEventListener("click", () => moveMonth(-1));
document.querySelector("#next-month").addEventListener("click", () => moveMonth(1));
document.querySelector("#today-button").addEventListener("click", showToday);
document.querySelector("#add-event-button").addEventListener("click", () => openEventDialog());
document.querySelector("#close-dialog").addEventListener("click", () => eventDialog.close());
deleteButton.addEventListener("click", deleteCurrentEvent);
eventForm.addEventListener("submit", saveEvent);
daysGrid.addEventListener("click", (event) => {
  if (Date.now() < suppressCalendarClickUntil) return;
  const button = event.target.closest("[data-date]");
  if (!button) return;
  selectedDate = parseDateKey(button.dataset.date);
  visibleMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  render();
});
calendarCard.addEventListener("touchstart", (event) => {
  if (event.touches.length !== 1 || event.target.closest(".month-controls")) {
    swipeStart = null;
    return;
  }
  const touch = event.touches[0];
  swipeStart = { x: touch.clientX, y: touch.clientY };
}, { passive: true });
calendarCard.addEventListener("touchend", (event) => {
  if (!swipeStart || event.changedTouches.length !== 1) {
    swipeStart = null;
    return;
  }

  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - swipeStart.x;
  const deltaY = touch.clientY - swipeStart.y;
  swipeStart = null;

  if (Math.abs(deltaX) < 35 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.25) return;
  suppressCalendarClickUntil = Date.now() + 500;
  // 左スワイプ: 翌月、右スワイプ: 前月
  moveMonth(deltaX < 0 ? 1 : -1);
}, { passive: true });
calendarCard.addEventListener("touchcancel", () => {
  swipeStart = null;
}, { passive: true });
agendaList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit-id]");
  if (button) openEventDialog(button.dataset.editId);
});
let dialogPointerDownOnBackdrop = false;
eventDialog.addEventListener("pointerdown", (event) => {
  const rect = eventDialog.getBoundingClientRect();
  dialogPointerDownOnBackdrop = event.target === eventDialog
    && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom);
});
eventDialog.addEventListener("click", (event) => {
  if (!dialogPointerDownOnBackdrop) return;
  dialogPointerDownOnBackdrop = false;
  const rect = eventDialog.getBoundingClientRect();
  if (event.target === eventDialog
    && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) {
    eventDialog.close();
  }
});
eventDialog.addEventListener("close", () => {
  dialogPointerDownOnBackdrop = false;
  eventForm.reset();
  formError.textContent = "";
  editingId = null;
});

render();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    showToast("オフライン機能を有効にできませんでした。");
  });
}

function loadEvents() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed) || parsed.some((item) => !isValidEvent(item))) {
      throw new Error("予定データの形式が正しくありません。");
    }
    return parsed;
  } catch (error) {
    console.error("予定の読み込みに失敗しました。", error);
    queueMicrotask(() => showToast("予定を読み込めませんでした。保存データを確認してください。"));
    return [];
  }
}

function isValidEvent(event) {
  return event
    && typeof event.id === "string"
    && event.id.trim().length > 0
    && typeof event.title === "string"
    && event.title.trim().length > 0
    && isDateKey(event.date)
    && isTimeString(event.start)
    && isTimeString(event.end)
    && event.end > event.start
    && (event.notes === undefined || typeof event.notes === "string")
    && Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, event.category);
}

function isTimeString(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function compareEvents(a, b) {
  return a.start.localeCompare(b.start)
    || a.end.localeCompare(b.end)
    || a.title.localeCompare(b.title, "ja");
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function isDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return dateKey(parseDateKey(value)) === value;
}

function formatMonth(date) {
  return new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "long" }).format(date);
}

function formatSelectedDate(date) {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(date);
}

function moveMonth(amount) {
  const day = selectedDate.getDate();
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + amount, 1);
  const finalDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  selectedDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), Math.min(day, finalDay));
  render();
}

function showToday() {
  selectedDate = startOfDay(new Date());
  visibleMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  render();
}

function render() {
  renderCalendar();
  renderAgenda();
}

function getJapaneseHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year);

  const holidays = new Map();
  const add = (month, day, name) => {
    holidays.set(dateKey(new Date(year, month - 1, day)), name);
  };
  const addNthMonday = (month, occurrence, name) => {
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const day = 1 + ((8 - firstWeekday) % 7) + (occurrence - 1) * 7;
    add(month, day, name);
  };

  if (year >= 1948) {
    add(1, 1, "元日");
    if (year >= 2000) addNthMonday(1, 2, "成人の日");
    else add(1, 15, "成人の日");

    if (year >= 1967) add(2, 11, "建国記念の日");
    if (year >= 2020) add(2, 23, "天皇誕生日");
    else if (year >= 1989 && year <= 2018) add(12, 23, "天皇誕生日");

    if (year >= 1989) {
      add(4, 29, year >= 2007 ? "昭和の日" : "みどりの日");
    } else {
      add(4, 29, "天皇誕生日");
    }

    add(5, 3, "憲法記念日");
    if (year >= 2007) add(5, 4, "みどりの日");
    add(5, 5, "こどもの日");

    if (year >= 1966) {
      if (year >= 2003) addNthMonday(9, 3, "敬老の日");
      else add(9, 15, "敬老の日");
    }

    if (year >= 1948) {
      add(11, 3, "文化の日");
      add(11, 23, "勤労感謝の日");
    }
  }

  if (year >= 1980 && year <= 2099) {
    const springEquinox = Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    const autumnEquinox = Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    add(3, springEquinox, "春分の日");
    add(9, autumnEquinox, "秋分の日");
  }

  if (year === 2019) {
    add(5, 1, "天皇の即位の日");
    add(10, 22, "即位礼正殿の儀");
  }

  if (year === 2020) {
    add(7, 23, "海の日");
    add(7, 24, "スポーツの日");
    add(8, 10, "山の日");
  } else if (year === 2021) {
    add(7, 22, "海の日");
    add(7, 23, "スポーツの日");
    add(8, 8, "山の日");
  } else {
    if (year >= 1996) {
      if (year >= 2003) addNthMonday(7, 3, "海の日");
      else add(7, 20, "海の日");
    }
    if (year >= 2016) add(8, 11, "山の日");
    if (year >= 2000) {
      addNthMonday(10, 2, year >= 2020 ? "スポーツの日" : "体育の日");
    } else if (year >= 1966) {
      add(10, 10, "体育の日");
    }
  }

  const namedHolidays = new Set(holidays.keys());

  if (year >= 1986) {
    const yearEnd = new Date(year, 11, 31);
    for (let date = new Date(year, 0, 2); date < yearEnd; date.setDate(date.getDate() + 1)) {
      const key = dateKey(date);
      const previousKey = dateKey(new Date(year, date.getMonth(), date.getDate() - 1));
      const nextKey = dateKey(new Date(year, date.getMonth(), date.getDate() + 1));
      if (date.getDay() !== 0 && !namedHolidays.has(key) && namedHolidays.has(previousKey) && namedHolidays.has(nextKey)) {
        holidays.set(key, "国民の休日");
      }
    }
  }

  if (year >= 1973) {
    const sundayHolidays = [...namedHolidays]
      .filter((key) => {
        const date = parseDateKey(key);
        if (date.getDay() !== 0) return false;
        return year > 1973 || key >= "1973-04-12";
      })
      .sort();
    sundayHolidays.forEach((key) => {
      const observed = parseDateKey(key);
      if (year >= 2007) {
        do {
          observed.setDate(observed.getDate() + 1);
        } while (holidays.has(dateKey(observed)));
        holidays.set(dateKey(observed), "振替休日");
      } else {
        observed.setDate(observed.getDate() + 1);
        if (!holidays.has(dateKey(observed))) {
          holidays.set(dateKey(observed), "振替休日");
        }
      }
    });
  }

  holidayCache.set(year, holidays);
  return holidays;
}

function renderCalendar() {
  monthLabel.textContent = formatMonth(visibleMonth);
  daysGrid.replaceChildren();

  const firstDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const monthLength = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const leadingDays = firstDay.getDay();
  const cellCount = Math.ceil((leadingDays + monthLength) / 7) * 7;
  const todayKey = dateKey(new Date());

  for (let index = 0; index < cellCount; index += 1) {
    const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), index - leadingDays + 1);
    const key = dateKey(date);
    const dayEvents = events
      .filter((item) => item.date === key)
      .sort(compareEvents);
    const holidayName = getJapaneseHolidays(date.getFullYear()).get(key);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "day-cell";
    button.dataset.date = key;
    button.setAttribute("aria-pressed", String(key === dateKey(selectedDate)));
    if (key === todayKey) button.setAttribute("aria-current", "date");
    button.setAttribute(
      "aria-label",
      `${formatSelectedDate(date)}${holidayName ? `、${holidayName}` : ""}${dayEvents.length ? `、予定${dayEvents.length}件` : ""}`,
    );
    if (date.getMonth() !== visibleMonth.getMonth()) button.classList.add("outside-month");
    if (date.getDay() === 0) button.classList.add("is-sunday");
    if (date.getDay() === 6) button.classList.add("is-saturday");
    if (holidayName) {
      button.classList.add("is-holiday");
      button.title = holidayName;
    }
    if (key === todayKey) button.classList.add("is-today");
    if (key === dateKey(selectedDate)) button.classList.add("is-selected");

    const number = document.createElement("span");
    number.className = "day-number";
    number.textContent = String(date.getDate());
    button.append(number);

    const dots = document.createElement("span");
    dots.className = "day-dots";
    dots.setAttribute("aria-hidden", "true");
    dayEvents.slice(0, 3).forEach((item) => {
      const dot = document.createElement("i");
      dot.className = `day-dot dot-${item.category}`;
      dots.append(dot);
    });
    if (dayEvents.length > 3) {
      const more = document.createElement("span");
      more.className = "day-more";
      more.textContent = `+${dayEvents.length - 3}`;
      dots.append(more);
    }
    button.append(dots);
    daysGrid.append(button);
  }
}

function renderAgenda() {
  const key = dateKey(selectedDate);
  const dayEvents = events
    .filter((item) => item.date === key)
    .sort(compareEvents);

  agendaHeading.textContent = formatSelectedDate(selectedDate);
  eventCount.textContent = `${dayEvents.length}件の予定`;
  agendaList.replaceChildren();

  if (dayEvents.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = '<span class="empty-illustration" aria-hidden="true">✳</span><strong>この日の予定はありません</strong><span>余白のある一日も、いい一日。</span>';
    agendaList.append(empty);
    return;
  }

  dayEvents.forEach((item) => agendaList.append(createEventCard(item)));
}

function createEventCard(item) {
  const card = document.createElement("article");
  card.className = "agenda-event";

  const time = document.createElement("div");
  time.className = "event-time";
  time.append(document.createTextNode(item.start));
  const separator = document.createElement("span");
  separator.className = "event-time-separator";
  separator.textContent = "〜";
  time.append(separator, document.createTextNode(item.end));

  const accent = document.createElement("span");
  accent.className = `event-accent dot-${item.category}`;
  accent.setAttribute("aria-hidden", "true");

  const details = document.createElement("div");
  details.className = "event-details";
  const title = document.createElement("h3");
  title.className = "event-title";
  title.textContent = item.title;
  details.append(title);

  const meta = document.createElement("div");
  meta.className = "event-meta";
  const category = document.createElement("span");
  category.className = "event-category";
  category.textContent = CATEGORY_LABELS[item.category];
  meta.append(category);
  if (item.notes) {
    const notes = document.createElement("span");
    notes.className = "event-notes";
    notes.textContent = item.notes;
    meta.append(notes);
  }
  details.append(meta);

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.className = "edit-event-button";
  editButton.dataset.editId = item.id;
  editButton.setAttribute("aria-label", `${item.title}を編集`);
  editButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  card.append(time, accent, details, editButton);
  return card;
}

function openEventDialog(id = null) {
  eventForm.reset();
  formError.textContent = "";
  editingId = id;
  deleteButton.hidden = !id;

  if (id) {
    const item = events.find((event) => event.id === id);
    if (!item) {
      showToast("予定が見つかりませんでした。");
      return;
    }
    document.querySelector("#dialog-title").textContent = "予定を編集";
    document.querySelector("#event-title").value = item.title;
    document.querySelector("#event-date").value = item.date;
    document.querySelector("#event-start").value = item.start;
    document.querySelector("#event-end").value = item.end;
    document.querySelector("#event-category").value = item.category;
    document.querySelector("#event-notes").value = item.notes || "";
  } else {
    document.querySelector("#dialog-title").textContent = "新しい予定";
    document.querySelector("#event-date").value = dateKey(selectedDate);
  }

  eventDialog.showModal();
  document.querySelector("#event-title").focus();
}

function saveEvent(event) {
  event.preventDefault();
  formError.textContent = "";

  const formData = new FormData(eventForm);
  const title = String(formData.get("title") ?? "").trim();
  const start = String(formData.get("start") ?? "");
  const end = String(formData.get("end") ?? "");
  if (!title) {
    formError.textContent = "予定の名前を入力してください。";
    document.querySelector("#event-title").focus();
    return;
  }
  if (!isTimeString(start) || !isTimeString(end)) {
    formError.textContent = "正しい時刻を入力してください。";
    document.querySelector(isTimeString(start) ? "#event-end" : "#event-start").focus();
    return;
  }
  if (end <= start) {
    formError.textContent = "終了時刻は開始時刻より後にしてください。";
    document.querySelector("#event-end").focus();
    return;
  }

  const isEditing = Boolean(editingId);
  const item = {
    id: editingId || createId(),
    title,
    date: String(formData.get("date") ?? ""),
    start,
    end,
    category: String(formData.get("category") ?? ""),
    notes: String(formData.get("notes") ?? "").trim(),
  };
  if (!isValidEvent(item)) {
    formError.textContent = "入力内容を確認してください。";
    return;
  }

  const nextEvents = isEditing
    ? events.map((saved) => saved.id === editingId ? item : saved)
    : [...events, item];
  if (!persistEvents(nextEvents)) return;

  events = nextEvents;
  selectedDate = parseDateKey(item.date);
  visibleMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  eventDialog.close();
  render();
  showToast(isEditing ? "予定を更新しました。" : "予定を追加しました。");
}

function deleteCurrentEvent() {
  const item = events.find((event) => event.id === editingId);
  if (!item || !window.confirm(`「${item.title}」を削除しますか？`)) return;

  const nextEvents = events.filter((event) => event.id !== editingId);
  if (!persistEvents(nextEvents)) return;
  events = nextEvents;
  eventDialog.close();
  render();
  showToast("予定を削除しました。");
}

function persistEvents(nextEvents) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextEvents));
    return true;
  } catch (error) {
    console.error("予定の保存に失敗しました。", error);
    showToast("予定を保存できませんでした。端末の空き容量をご確認ください。");
    return false;
  }
}

function createId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function showToast(message) {
  window.clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimeout = window.setTimeout(() => toast.classList.remove("is-visible"), 3200);
}
