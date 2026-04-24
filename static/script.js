const API = "/api";

// ─── State ───────────────────────────────────────────────────
let currentUser = JSON.parse(localStorage.getItem("fr_user") || "null");
let selectedRating = 0;
let filterRating = 0;
let searchTimeout = null;

const ratingLabels = ["", "Плохо", "Так себе", "Нормально", "Хорошо", "Отлично!"];

// ─── Init ────────────────────────────────────────────────────
window.onload = async () => {
    updateUserUI();
    await Promise.all([loadReviews(), loadRestaurantsIntoSelects()]);
    initStars();
};

// ─── User ────────────────────────────────────────────────────
function updateUserUI() {
    const badge = document.getElementById("userBadge");
    const btn   = document.getElementById("registerBtn");
    const input = document.getElementById("reviewAuthor");
    if (currentUser) {
        badge.classList.remove("hidden");
        btn.classList.add("hidden");
        document.getElementById("userName").textContent = currentUser.name;
        if (input) input.value = currentUser.name;
    } else {
        badge.classList.add("hidden");
        btn.classList.remove("hidden");
    }
}

function logout() {
    currentUser = null;
    localStorage.removeItem("fr_user");
    updateUserUI();
}

async function loadUsersList() {
    const res  = await fetch(`${API}/users`);
    const list = await res.json();
    const el   = document.getElementById("usersList");
    if (!list.length) { el.innerHTML = `<p class="muted-small">Нет зарегистрированных пользователей</p>`; return; }
    el.innerHTML = `<p class="quick-login-label">Быстрый вход:</p>` +
        list.map(u => `
        <button class="user-quick-btn" onclick="loginAs('${u.id}','${escHtml(u.name)}','${escHtml(u.email)}')">
            <span class="uqb-avatar">👤</span>
            <span class="uqb-name">${escHtml(u.name)}</span>
            <span class="uqb-email">${escHtml(u.email)}</span>
        </button>`).join("");
}

function loginAs(id, name, email) {
    currentUser = { id, name, email };
    localStorage.setItem("fr_user", JSON.stringify(currentUser));
    updateUserUI();
    closeModal("registerModal");
}

async function registerUser() {
    const name  = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const errEl = document.getElementById("regError");

    if (!name)  return showError(errEl, "Введите имя");
    if (!email) return showError(errEl, "Введите email");
    errEl.classList.add("hidden");

    const res  = await fetch(`${API}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email }),
    });
    const data = await res.json();
    if (!res.ok) return showError(errEl, data.detail || "Ошибка регистрации");

    loginAs(data.id, data.name, data.email);
}

// ─── Reviews feed ────────────────────────────────────────────
async function loadReviews() {
    const search = document.getElementById("searchInput").value.trim();
    const restId = document.getElementById("restaurantFilter")?.value || "";

    const params = new URLSearchParams();
    if (search)       params.set("search", search);
    if (filterRating) params.set("rating", filterRating);
    if (restId)       params.set("restaurant_id", restId);

    const res  = await fetch(`${API}/reviews?${params}`);
    const data = await res.json();

    document.getElementById("reviewCount").textContent = `${data.length} отзывов`;
    renderFeed(data);
}

function renderFeed(list) {
    const el = document.getElementById("reviewsFeed");
    if (!list.length) {
        el.innerHTML = `<div class="empty-state">😔 Отзывов пока нет — будьте первым!</div>`;
        return;
    }
    el.innerHTML = list.map(r => `
        <div class="review-card">
            <div class="rv-restaurant">
                <span class="rv-rest-name" onclick="openRestaurantModal('${r.restaurant_id}')">
                    🍽 ${escHtml(r.restaurant_name || "Неизвестный ресторан")}
                </span>
            </div>
            <div class="rv-top">
                <div class="rv-author-wrap">
                    <span class="rv-avatar">👤</span>
                    <span class="rv-author">${escHtml(r.author)}</span>
                </div>
                <span class="rv-stars">${starsHtml(r.rating)}</span>
            </div>
            <div class="rv-text">${escHtml(r.text)}</div>
            <div class="rv-date">${formatDate(r.created_at)}</div>
        </div>
    `).join("");
}

// ─── Restaurants for selects ─────────────────────────────────
async function loadRestaurantsIntoSelects() {
    const res  = await fetch(`${API}/restaurants`);
    const list = await res.json();

    const filterSel = document.getElementById("restaurantFilter");
    list.forEach(r => {
        const opt = new Option(r.name, r.id);
        filterSel.appendChild(opt);
    });

    const reviewSel = document.getElementById("reviewRestaurantSelect");
    list.forEach(r => {
        const opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = r.name;
        reviewSel.insertBefore(opt, reviewSel.querySelector("option[value='__new__']"));
    });
}

// ─── Search & filter ─────────────────────────────────────────
function onSearch() {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(loadReviews, 300);
}

function toggleFilterPanel() {
    document.getElementById("filterPanel").classList.toggle("hidden");
}

function setRatingFilter(val) {
    filterRating = val;
    document.querySelectorAll(".rf-star").forEach(s => {
        s.classList.toggle("active", parseInt(s.dataset.v) === val);
    });
    const badge = document.getElementById("filterBadge");
    if (val > 0) { badge.textContent = "1"; badge.classList.remove("hidden"); }
    else badge.classList.add("hidden");
    loadReviews();
}

function clearFilters() {
    filterRating = 0;
    document.getElementById("restaurantFilter").value = "";
    document.getElementById("searchInput").value = "";
    document.querySelectorAll(".rf-star").forEach(s => s.classList.remove("active"));
    document.getElementById("filterBadge").classList.add("hidden");
    loadReviews();
    document.getElementById("filterPanel").classList.add("hidden");
}

// ─── Add review modal ────────────────────────────────────────
function openAddReview() {
    if (!currentUser) {
        openModal("registerModal");
        return;
    }

    const authorInput = document.getElementById("reviewAuthor");
    authorInput.value = currentUser.name;

    selectedRating = 0;
    updateModalStars(0);
    document.getElementById("reviewText").value = "";
    document.getElementById("reviewError").classList.add("hidden");
    document.getElementById("reviewRestaurantSelect").value = "";
    document.getElementById("newRestaurantFields").classList.add("hidden");

    openModal("reviewModal");
}

function onRestaurantSelectChange() {
    const val = document.getElementById("reviewRestaurantSelect").value;
    document.getElementById("newRestaurantFields").classList.toggle("hidden", val !== "__new__");
}

async function submitReview() {
    const restaurantId = document.getElementById("reviewRestaurantSelect").value;
    const author       = document.getElementById("reviewAuthor").value.trim();
    const text         = document.getElementById("reviewText").value.trim();
    const errEl        = document.getElementById("reviewError");

    if (!restaurantId)   return showError(errEl, "Выберите ресторан");
    if (!author)         return showError(errEl, "Введите ваше имя");
    if (!selectedRating) return showError(errEl, "Выберите оценку");
    if (!text)           return showError(errEl, "Напишите текст отзыва");
    errEl.classList.add("hidden");

    const body = {
        restaurant_id: restaurantId,
        author,
        rating: selectedRating,
        text,
        user_id: currentUser?.id || null,
    };

    if (restaurantId === "__new__") {
        const name = document.getElementById("newRestName").value.trim();
        if (!name) return showError(errEl, "Введите название нового ресторана");
        body.new_restaurant_name    = name;
        body.new_restaurant_cuisine = document.getElementById("newRestCuisine").value.trim();
        body.new_restaurant_city    = document.getElementById("newRestCity").value.trim();
        body.new_restaurant_street  = document.getElementById("newRestStreet").value.trim();
    }

    const res = await fetch(`${API}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });

    if (res.ok) {
        closeModal("reviewModal");
        if (restaurantId === "__new__") {
            const filterSel = document.getElementById("restaurantFilter");
            const reviewSel = document.getElementById("reviewRestaurantSelect");
            while (filterSel.options.length > 1) filterSel.remove(1);
            while (reviewSel.options.length > 2) reviewSel.remove(1);
            await loadRestaurantsIntoSelects();
        }
        await loadReviews();
    } else {
        const err = await res.json();
        showError(errEl, err.detail || "Неизвестная ошибка");
    }
}

// ─── Restaurant modal ────────────────────────────────────────
async function openRestaurantModal(restaurantId) {
    const [restRes, revRes] = await Promise.all([
        fetch(`${API}/restaurants`),
        fetch(`${API}/restaurants/${restaurantId}/reviews`)
    ]);
    const restaurants = await restRes.json();
    const reviews     = await revRes.json();
    const r = restaurants.find(x => x.id === restaurantId);
    if (!r) return;

    const avg   = r.stats?.avg_rating || 0;
    const count = r.stats?.review_count || 0;

    // Распределение по звёздам
    const dist = {1:0, 2:0, 3:0, 4:0, 5:0};
    reviews.forEach(rv => dist[rv.rating] = (dist[rv.rating] || 0) + 1);

    document.getElementById("restModalName").textContent    = r.name;
    document.getElementById("restModalCuisine").textContent = r.cuisine || "Кухня не указана";
    document.getElementById("restModalAddress").textContent =
        [r.address?.city, r.address?.street].filter(Boolean).join(", ") || "Адрес не указан";
    document.getElementById("restModalAvg").textContent     = avg ? avg.toFixed(1) : "—";
    document.getElementById("restModalCount").textContent   = `${count} отзывов`;
    document.getElementById("restModalStars").innerHTML     = avg ? starsHtml(Math.round(avg)) : "—";

    // Полоски распределения
    document.getElementById("restModalBars").innerHTML = [5,4,3,2,1].map(star => {
        const c   = dist[star] || 0;
        const pct = count > 0 ? Math.round((c / count) * 100) : 0;
        return `
        <div class="dist-row">
            <span class="dist-label">${star}★</span>
            <div class="dist-bar-wrap">
                <div class="dist-bar" style="width:${pct}%"></div>
            </div>
            <span class="dist-count">${c}</span>
        </div>`;
    }).join("");

    // Последние отзывы
    document.getElementById("restModalReviews").innerHTML = reviews.length
        ? reviews.slice(0, 5).map(rv => `
            <div class="review-card" style="animation:none">
                <div class="rv-top">
                    <div class="rv-author-wrap">
                        <span class="rv-avatar">👤</span>
                        <span class="rv-author">${escHtml(rv.author)}</span>
                    </div>
                    <span class="rv-stars">${starsHtml(rv.rating)}</span>
                </div>
                <div class="rv-text">${escHtml(rv.text)}</div>
                <div class="rv-date">${formatDate(rv.created_at)}</div>
            </div>`).join("")
        : `<div class="empty-state" style="padding:20px">Отзывов пока нет</div>`;

    openModal("restaurantModal");
}

// ─── Stars ───────────────────────────────────────────────────
function initStars() {
    document.querySelectorAll("#modalStars .star").forEach(star => {
        star.addEventListener("click", () => {
            selectedRating = parseInt(star.dataset.v);
            updateModalStars(selectedRating);
        });
        star.addEventListener("mouseenter", () => updateModalStars(parseInt(star.dataset.v)));
        star.addEventListener("mouseleave", () => updateModalStars(selectedRating));
    });
}

function updateModalStars(val) {
    document.querySelectorAll("#modalStars .star").forEach(s => {
        s.classList.toggle("active", parseInt(s.dataset.v) <= val);
    });
    document.getElementById("ratingLabel").textContent = ratingLabels[val] || "—";
}

function starsHtml(rating) {
    return "★".repeat(rating) + "☆".repeat(5 - rating);
}

// ─── Modals ──────────────────────────────────────────────────
async function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
    document.body.style.overflow = "hidden";
    if (id === "registerModal") await loadUsersList();
}

function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
    document.body.style.overflow = "";
}

function closeModalOutside(event, id) {
    if (event.target.id === id) closeModal(id);
}

// ─── Helpers ─────────────────────────────────────────────────
function escHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function formatDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function showError(el, msg) {
    el.textContent = msg;
    el.classList.remove("hidden");
}