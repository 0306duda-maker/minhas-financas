(function () {
  "use strict";

  const config = window.FINANCAS_CONFIG || {};
  const baseUrl = String(config.supabaseUrl || "").replace(/\/+$/, "");
  const anonKey = String(config.supabaseAnonKey || "");
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(baseUrl) &&
    anonKey.length > 20 && !anonKey.includes("SUA_CHAVE");
  const categories = {
    expense: ["Moradia", "Mercado", "Saúde", "Cartões", "Parcelas", "Transporte", "Lazer", "Compras", "Educação", "Patrimônio", "Outros"],
    income: ["Salário", "Extra", "Outras receitas"]
  };
  const $ = (id) => document.getElementById(id);
  const state = {
    session: null,
    user: null,
    transactions: [],
    goals: [],
    profile: { theme: "pink", household_id: null },
    wallet: "personal",
    view: "overview",
    type: "expense",
    editingId: null,
    month: localMonth(new Date())
  };
  const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

  function localMonth(date) {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
  }

  function setMessage(id, text, isError) {
    const node = $(id);
    node.textContent = text || "";
    node.classList.toggle("error", Boolean(isError));
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function storedSession() {
    try {
      return JSON.parse(localStorage.getItem("minhas-financas-session") || "null");
    } catch (error) {
      throw new Error("Não foi possível ler a sessão salva neste navegador.");
    }
  }

  function saveSession(session) {
    state.session = session;
    try {
      if (session) localStorage.setItem("minhas-financas-session", JSON.stringify(session));
      else localStorage.removeItem("minhas-financas-session");
    } catch (error) {
      throw new Error("O navegador não conseguiu salvar a sessão. Verifique o espaço disponível.");
    }
  }

  async function authRequest(path, body) {
    const response = await fetch(baseUrl + "/auth/v1/" + path, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.msg || data.message || data.error_description || "Não foi possível autenticar.");
    return data;
  }

  async function refreshSession() {
    if (!state.session || !state.session.refresh_token) {
      saveSession(null);
      throw new Error("Sua sessão expirou. Entre novamente.");
    }
    const refreshed = await authRequest("token?grant_type=refresh_token", {
      refresh_token: state.session.refresh_token
    });
    saveSession(refreshed);
    return refreshed;
  }

  async function api(path, options) {
    const opts = options || {};
    const needsAuth = opts.auth !== false;
    const headers = { apikey: anonKey, "Content-Type": "application/json" };
    if (needsAuth) {
      if (!state.session || !state.session.access_token) throw new Error("Entre novamente para continuar.");
      headers.Authorization = "Bearer " + state.session.access_token;
    } else {
      headers.Authorization = "Bearer " + anonKey;
    }
    if (opts.prefer) headers.Prefer = opts.prefer;
    const init = { method: opts.method || "GET", headers: headers };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
    let response = await fetch(baseUrl + path, init);
    if (response.status === 401 && needsAuth && state.session && state.session.refresh_token) {
      await refreshSession();
      headers.Authorization = "Bearer " + state.session.access_token;
      response = await fetch(baseUrl + path, init);
    }
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) {
      const detail = data && (data.message || data.error_description || data.hint);
      throw new Error(detail || "Falha ao acessar os dados. Confira a configuração do Supabase.");
    }
    return data;
  }

  function showWorkspace(visible) {
    $("auth").hidden = visible;
    $("workspace").hidden = !visible;
  }

  function categoriesFor(type) {
    return categories[type] || categories.expense;
  }

  function fillCategories(selected) {
    $("category").innerHTML = categoriesFor(state.type)
      .map((item) => '<option value="' + esc(item) + '">' + esc(item) + "</option>").join("");
    if (selected && categoriesFor(state.type).includes(selected)) $("category").value = selected;
  }

  function monthTransactions() {
    return state.transactions.filter((item) => item.transaction_date.slice(0, 7) === state.month);
  }

  function walletFilter() {
    if (state.wallet === "couple" && state.profile.household_id) {
      return "&household_id=eq." + encodeURIComponent(state.profile.household_id);
    }
    if (state.wallet === "couple") return "&household_id=eq.00000000-0000-0000-0000-000000000000";
    return "&household_id=is.null&user_id=eq." + encodeURIComponent(state.user.id);
  }

  function total(items, type) {
    return items.filter((item) => item.type === type).reduce((sum, item) => sum + Number(item.amount), 0);
  }

  function sorted(items) {
    return items.slice().sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
  }

  function addMonths(dateString, count) {
    const date = new Date(dateString + "T12:00:00");
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + count);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, lastDay));
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" +
      String(date.getDate()).padStart(2, "0");
  }

  function offsetMonth(month, count) {
    const parts = month.split("-").map(Number);
    const date = new Date(parts[0], parts[1] - 1 + count, 1);
    return localMonth(date);
  }

  function transactionRows(items, canDelete) {
    if (!items.length) return '<div class="empty">Nada por aqui ainda. Toque em “+ Lançar” para começar.</div>';
    return '<div class="rows">' + items.map((item) => {
      const income = item.type === "income";
      const date = new Date(item.transaction_date + "T12:00:00").toLocaleDateString("pt-BR");
      return '<div class="row" data-edit-transaction="' + esc(item.id) + '"><span class="dot">' + esc(item.category.slice(0, 2)) + '</span>' +
        '<div class="row-info"><strong>' + esc(item.description || item.category) + '</strong>' +
        '<small>' + esc(item.category) + " · " + date + "</small></div>" +
        '<span class="money ' + (income ? "income" : "expense") + '">' +
        (income ? "+ " : "− ") + fmt.format(Number(item.amount)) + "</span>" +
        (canDelete ? '<button class="delete-button" data-delete-transaction="' + esc(item.id) + '" aria-label="Apagar lançamento">×</button>' : "") +
        "</div>";
    }).join("") + "</div>";
  }

  function goalMarkup(goal, controls) {
    const target = Number(goal.target_amount);
    const saved = Number(goal.saved_amount);
    const percent = target > 0 ? Math.min(100, saved / target * 100) : 0;
    return '<div class="goal"><div class="goal-title"><strong>' + esc(goal.name) + '</strong><span>' +
      fmt.format(saved) + " de " + fmt.format(target) + '</span></div><div class="progress"><span style="width:' +
      percent.toFixed(1) + '%"></span></div><small class="muted">' + percent.toFixed(1).replace(".", ",") +
      "% · faltam " + fmt.format(Math.max(0, target - saved)) + "</small>" +
      (controls ? '<div class="goal-actions"><input type="number" min="0.01" step="0.01" placeholder="Valor" data-goal-amount="' +
        esc(goal.id) + '"><button class="button secondary" data-goal-change="add" data-goal-id="' + esc(goal.id) +
        '">Guardar</button><button class="button secondary" data-goal-change="remove" data-goal-id="' + esc(goal.id) +
        '">Retirar</button><button class="delete-button" data-delete-goal="' + esc(goal.id) +
        '" aria-label="Excluir meta">×</button></div>' : "") + "</div>";
  }

  function overview() {
    const items = monthTransactions();
    const incomes = total(items, "income");
    const expenses = total(items, "expense");
    const categoriesTotal = {};
    items.filter((item) => item.type === "expense").forEach((item) => {
      categoriesTotal[item.category] = (categoriesTotal[item.category] || 0) + Number(item.amount);
    });
    const categoryLines = Object.keys(categoriesTotal).sort((a, b) => categoriesTotal[b] - categoriesTotal[a])
      .map((name) => '<div class="category-line"><span>' + esc(name) + '</span><strong>' +
        fmt.format(categoriesTotal[name]) + "</strong></div>").join("");
    const recent = sorted(items).slice(0, 6);
    const rate = incomes > 0 ? Math.max(0, Math.round((incomes - expenses) / incomes * 100)) : 0;
    const recentMonths = Array.from({ length: 6 }, (_, index) => offsetMonth(state.month, index - 5));
    const peak = Math.max(1, ...recentMonths.map((month) =>
      Math.max(total(state.transactions.filter((item) => item.transaction_date.slice(0, 7) === month), "income"),
        total(state.transactions.filter((item) => item.transaction_date.slice(0, 7) === month), "expense"))));
    const bars = recentMonths.map((month) => {
      const monthItems = state.transactions.filter((item) => item.transaction_date.slice(0, 7) === month);
      const incomeHeight = total(monthItems, "income") / peak * 100;
      const expenseHeight = total(monthItems, "expense") / peak * 100;
      const label = new Intl.DateTimeFormat("pt-BR", { month: "short" })
        .format(new Date(month + "-01T12:00:00")).replace(".", "");
      return '<div class="bar-column"><div class="bar-pair"><i class="bar-income" title="Entradas: ' +
        fmt.format(total(monthItems, "income")) + '" style="height:' + incomeHeight + '%"></i><i class="bar-expense" title="Saídas: ' +
        fmt.format(total(monthItems, "expense")) + '" style="height:' + expenseHeight + '%"></i></div>' +
        esc(label) + "</div>";
    }).join("");
    return '<div class="kpis"><div class="kpi income"><small>Entrou no mês</small><strong>' + fmt.format(incomes) +
      '</strong></div><div class="kpi expense"><small>Saiu no mês</small><strong>' + fmt.format(expenses) +
      '</strong></div><div class="kpi left"><small>Sobrou</small><strong>' + fmt.format(incomes - expenses) +
      '</strong></div><div class="kpi rate"><small>Índice de poupança</small><strong>' + rate +
      '%</strong></div></div><div class="grid"><article class="card"><h2>Despesas por categoria</h2>' +
      (categoryLines ? '<div class="category-list">' + categoryLines + '</div>' : '<div class="empty">Nenhuma despesa neste mês.</div>') +
      '</article><article class="card"><h2>Últimos 6 meses</h2><div class="bars">' + bars + "</div>" +
      '</article><article class="card"><h2>Metas</h2>' +
      (state.goals.length ? state.goals.slice(0, 4).map((goal) => goalMarkup(goal, false)).join("") :
        '<div class="empty">Crie sua primeira meta na aba Metas.</div>') +
      '</article><article class="card wide"><h2>Últimas movimentações do mês</h2>' +
      transactionRows(recent, false) + "</article></div>";
  }

  function transactionsView() {
    return '<article class="card"><div class="toolbar"><h2>Movimentações</h2>' +
      '<input id="search" type="search" placeholder="Buscar por descrição ou categoria"></div>' +
      '<div id="transaction-list">' + transactionRows(sorted(monthTransactions()), true) + "</div></article>";
  }

  function goalsView() {
    return '<div class="grid"><article class="card">' +
      (state.goals.length ? state.goals.map((goal) => goalMarkup(goal, true)).join("") : '<div class="empty">Sem metas ainda.</div>') +
      '</article><article class="card"><h2>Nova meta</h2><form id="goal-form">' +
      '<label for="goal-name">Nome</label><input id="goal-name" maxlength="80" placeholder="Ex.: Viagem" required>' +
      '<label for="goal-target">Valor da meta (R$)</label><input id="goal-target" type="number" min="0.01" step="0.01" required>' +
      '<div class="form-actions"><button class="button primary" type="submit">Criar meta</button></div></form></article>' +
      '<article class="card wide"><h2>Backup dos dados</h2><p class="muted">Exporte seus dados para guardar uma cópia ou importe um backup anterior. A importação combina os registros com esta conta.</p>' +
      '<div class="backup-actions"><button id="backup-export" class="button secondary" type="button">Baixar backup</button>' +
      '<input id="backup-file" type="file" accept="application/json,.json" aria-label="Selecionar arquivo de backup">' +
      '<button id="backup-import" class="button primary" type="button">Importar backup</button></div></article></div>';
  }

  function render() {
    const names = { overview: "Visão geral", transactions: "Movimentações", goals: "Metas" };
    $("page-title").textContent = names[state.view];
    document.querySelectorAll(".nav-button[data-view]").forEach((button) => {
      button.classList.toggle("active", button.dataset.view === state.view);
    });
    $("month").value = state.month;
    $("view").innerHTML = state.view === "overview" ? overview() :
      state.view === "transactions" ? transactionsView() : goalsView();
  }

  async function loadData() {
    $("sync-status").textContent = "Carregando seus dados…";
    const [transactions, goals, profileRows] = await Promise.all([
      api("/rest/v1/transactions?select=*"+walletFilter()+"&order=transaction_date.desc"),
      api("/rest/v1/goals?select=*"+walletFilter()+"&order=created_at.desc"),
      api("/rest/v1/profiles?select=theme,household_id&id=eq." + encodeURIComponent(state.user.id))
    ]);
    state.transactions = transactions || [];
    state.goals = goals || [];
    if (!profileRows || !profileRows.length) {
      await api("/rest/v1/profiles", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: { id: state.user.id, theme: "pink" }
      });
      state.profile = { theme: "pink", household_id: null };
    } else {
      state.profile = profileRows[0];
    }
    applyTheme(state.profile.theme);
    $("account-email").textContent = state.user.email || "";
    $("sync-status").textContent = "Dados sincronizados com segurança";
    showWorkspace(true);
    render();
  }

  function applyTheme(theme) {
    const selected = theme === "blue" ? "blue" : "pink";
    state.profile.theme = selected;
    document.documentElement.dataset.theme = selected;
    $("theme").value = selected;
    $("theme-mobile").value = selected;
  }

  function setCoupleStatus() {
    const status = $("couple-status");
    if (state.profile.household_id) {
      status.textContent = "Esta conta já está conectada à carteira do casal.";
    } else {
      status.textContent = "Crie um código para convidar a outra pessoa ou entre com o código já criado.";
    }
  }

  async function createCouple() {
    let code = $("couple-code").value.trim();
    if (!code) code = crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
    $("couple-code").value = code;
    const result = await api("/rest/v1/rpc/create_household", {
      method: "POST", prefer: "return=representation", body: { p_code: code }
    });
    const household = Array.isArray(result) ? result[0] : result;
    state.profile.household_id = household.id;
    state.wallet = "couple";
    $("couple-dialog").close();
    setWalletButtons();
    await loadData();
    setMessage("app-message", "Carteira do casal criada. Compartilhe o código: " + code);
  }

  function setWalletButtons() {
    document.querySelectorAll("[data-wallet]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.wallet === state.wallet);
    });
  }

  async function joinCouple(event) {
    event.preventDefault();
    const code = $("couple-code").value.trim();
    if (!code) {
      setMessage("app-message", "Informe o código do casal.", true);
      return;
    }
    const result = await api("/rest/v1/rpc/join_household", {
      method: "POST", prefer: "return=representation", body: { p_code: code }
    });
    const household = Array.isArray(result) ? result[0] : result;
    state.profile.household_id = household.id;
    state.wallet = "couple";
    $("couple-dialog").close();
    setWalletButtons();
    await loadData();
    setMessage("app-message", "Carteira do casal conectada.");
  }

  function openTransaction(item) {
    if (state.wallet === "couple" && !state.profile.household_id) {
      $("couple-dialog").showModal();
      setCoupleStatus();
      return;
    }
    state.editingId = item ? item.id : null;
    state.type = item ? item.type : "expense";
    $("transaction-title").textContent = item ? "Editar lançamento" : "Novo lançamento";
    document.querySelectorAll("[data-type]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.type === state.type);
    });
    fillCategories(item && item.category);
    $("amount").value = item ? item.amount : "";
    $("description").value = item ? item.description || "" : "";
    const now = new Date();
    $("transaction-date").value = item ? item.transaction_date :
      now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" +
      String(now.getDate()).padStart(2, "0");
    $("repeat").value = 1;
    $("repeat").disabled = Boolean(item);
    $("transaction-dialog").showModal();
  }

  async function submitTransaction(event) {
    event.preventDefault();
    const amount = Number($("amount").value);
    const date = $("transaction-date").value;
    const repetitions = Math.max(1, Math.min(60, Number.parseInt($("repeat").value, 10) || 1));
    if (!Number.isFinite(amount) || amount <= 0 || !date) {
      setMessage("app-message", "Informe um valor positivo e uma data válida.", true);
      return;
    }
    const entry = {
      type: state.type,
      category: $("category").value,
      description: $("description").value.trim(),
      amount: amount,
      transaction_date: date,
      household_id: state.wallet === "couple" ? state.profile.household_id : null
    };
    if (state.editingId) {
      await api("/rest/v1/transactions?id=eq." + encodeURIComponent(state.editingId), {
        method: "PATCH", prefer: "return=minimal", body: entry
      });
    } else {
      const entries = Array.from({ length: repetitions }, (_, index) => {
        return Object.assign({}, entry, { transaction_date: addMonths(date, index) });
      });
      await api("/rest/v1/transactions", { method: "POST", prefer: "return=minimal", body: entries });
    }
    state.month = date.slice(0, 7);
    $("transaction-dialog").close();
    setMessage("app-message", "Lançamento salvo.");
    await loadData();
  }

  async function handleLogin(event) {
    event.preventDefault();
    setMessage("auth-message", "");
    try {
      const result = await authRequest("token?grant_type=password", {
        email: $("email").value.trim(), password: $("password").value
      });
      saveSession(result);
      state.user = result.user;
      await loadData();
    } catch (error) {
      setMessage("auth-message", error.message, true);
    }
  }

  async function handleSignup(event) {
    event.preventDefault();
    setMessage("auth-message", "");
    try {
      const result = await authRequest("signup", {
        email: $("new-email").value.trim(), password: $("new-password").value
      });
      if (!result.access_token) {
        setMessage("auth-message", "Conta criada. Confirme seu e-mail e depois entre.");
        return;
      }
      saveSession(result);
      state.user = result.user;
      await loadData();
    } catch (error) {
      setMessage("auth-message", error.message, true);
    }
  }

  async function logout() {
    try {
      if (state.session) {
        await fetch(baseUrl + "/auth/v1/logout", {
          method: "POST",
          headers: { apikey: anonKey, Authorization: "Bearer " + state.session.access_token }
        });
      }
    } finally {
      saveSession(null);
      state.user = null;
      state.transactions = [];
      state.goals = [];
      showWorkspace(false);
    }
  }

  async function changeGoal(event) {
    event.preventDefault();
    const button = event.target.closest("[data-goal-change]");
    if (!button) return;
    const input = document.querySelector('[data-goal-amount="' + CSS.escape(button.dataset.goalId) + '"]');
    const amount = Number(input.value);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Informe um valor maior que zero.");
    const goal = state.goals.find((item) => item.id === button.dataset.goalId);
    const current = Number(goal.saved_amount);
    const saved = button.dataset.goalChange === "add" ? current + amount : Math.max(0, current - amount);
    await api("/rest/v1/goals?id=eq." + encodeURIComponent(goal.id), {
      method: "PATCH", prefer: "return=minimal", body: { saved_amount: saved }
    });
    await loadData();
  }

  function validUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "");
  }

  function normaliseBackup(backup) {
    if (!backup || !Array.isArray(backup.transactions || backup.tx) ||
        !Array.isArray(backup.goals)) {
      throw new Error("O arquivo não contém um backup reconhecido.");
    }
    const transactions = (backup.transactions || backup.tx).map((item) => {
      const type = item.type || (item.t === "in" ? "income" : "expense");
      const amount = Number(item.amount == null ? item.v : item.amount);
      const date = item.transaction_date || item.dt;
      const category = item.category || item.c;
      if (!["income", "expense"].includes(type) || !Number.isFinite(amount) || amount <= 0 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || typeof category !== "string" || !category.trim()) {
        throw new Error("O backup contém um lançamento inválido.");
      }
      return {
        id: validUuid(item.id) ? item.id : crypto.randomUUID(),
        type: type,
        category: category.slice(0, 80),
        description: String(item.description || item.d || "").slice(0, 120),
        amount: amount,
        transaction_date: date
      };
    });
    const goals = backup.goals.map((item) => {
      const target = Number(item.target_amount == null ? item.t : item.target_amount);
      const saved = Number(item.saved_amount == null ? item.s : item.saved_amount);
      const name = item.name || item.n;
      if (typeof name !== "string" || !name.trim() || !Number.isFinite(target) || target <= 0 ||
          !Number.isFinite(saved) || saved < 0) throw new Error("O backup contém uma meta inválida.");
      return {
        id: validUuid(item.id) ? item.id : crypto.randomUUID(),
        name: name.slice(0, 80),
        target_amount: target,
        saved_amount: saved
      };
    });
    return { transactions: transactions, goals: goals };
  }

  async function exportBackup() {
    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      transactions: state.transactions,
      goals: state.goals
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "minhas-financas-backup.json";
    link.click();
    URL.revokeObjectURL(url);
    setMessage("app-message", "Backup baixado para este aparelho.");
  }

  async function importBackup() {
    const file = $("backup-file").files[0];
    if (!file) throw new Error("Selecione primeiro um arquivo de backup.");
    const parsed = JSON.parse(await file.text());
    const backup = normaliseBackup(parsed);
    if (!window.confirm("Importar " + backup.transactions.length + " lançamentos e " +
        backup.goals.length + " metas para esta conta? Registros com o mesmo ID serão atualizados.")) return;
    if (backup.transactions.length) {
      await api("/rest/v1/transactions?on_conflict=id", {
        method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
        body: backup.transactions.map((item) =>
          Object.assign({}, item, { household_id: state.wallet === "couple" ? state.profile.household_id : null }))
      });
    }
    if (backup.goals.length) {
      await api("/rest/v1/goals?on_conflict=id", {
        method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
        body: backup.goals.map((item) =>
          Object.assign({}, item, { household_id: state.wallet === "couple" ? state.profile.household_id : null }))
      });
    }
    await loadData();
    setMessage("app-message", "Backup importado para esta conta.");
  }

  async function handleClick(event) {
    const button = event.target.closest("button");
    if (!button) {
      const row = event.target.closest("[data-edit-transaction]");
      if (row) {
        const item = state.transactions.find((transaction) => transaction.id === row.dataset.editTransaction);
        if (item) openTransaction(item);
      }
      return;
    }
    if (button.dataset.view) {
      state.view = button.dataset.view;
      render();
    } else if (button.dataset.goalChange) {
      await changeGoal(event);
    } else if (button.dataset.close) {
      $(button.dataset.close).close();
    } else if (button.dataset.type) {
      state.type = button.dataset.type;
      document.querySelectorAll("[data-type]").forEach((item) =>
        item.classList.toggle("selected", item === button));
      fillCategories();
    } else if (button.dataset.deleteTransaction) {
      if (!window.confirm("Apagar este lançamento?")) return;
      try {
        await api("/rest/v1/transactions?id=eq." + encodeURIComponent(button.dataset.deleteTransaction), {
          method: "DELETE", prefer: "return=minimal"
        });
        await loadData();
      } catch (error) { setMessage("app-message", error.message, true); }
    } else if (button.dataset.deleteGoal) {
      if (!window.confirm("Excluir esta meta?")) return;
      try {
        await api("/rest/v1/goals?id=eq." + encodeURIComponent(button.dataset.deleteGoal), {
          method: "DELETE", prefer: "return=minimal"
        });
        await loadData();
      } catch (error) { setMessage("app-message", error.message, true); }
    } else if (button.id === "backup-export") {
      await exportBackup();
    } else if (button.id === "backup-import") {
      try { await importBackup(); }
      catch (error) { setMessage("app-message", error.message, true); }
    }
  }

  function handleSearch(event) {
    if (event.target.id !== "search") return;
    const query = event.target.value.toLocaleLowerCase("pt-BR");
    const matches = sorted(monthTransactions()).filter((item) =>
      ((item.description || "") + " " + item.category).toLocaleLowerCase("pt-BR").includes(query));
    $("transaction-list").innerHTML = transactionRows(matches, true);
  }

  function sessionFromHash() {
    if (!location.hash || location.hash.length < 2) return null;
    const params = new URLSearchParams(location.hash.slice(1));
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (!accessToken || !refreshToken) return null;
    history.replaceState(null, "", location.pathname + location.search);
    return { access_token: accessToken, refresh_token: refreshToken };
  }

  function loginWithGoogle() {
    const redirect = location.origin + location.pathname;
    location.href = baseUrl + "/auth/v1/authorize?provider=google&redirect_to=" +
      encodeURIComponent(redirect);
  }

  async function init() {
    $("month").value = state.month;
    if (!configured) {
      setMessage("auth-message", "O app ainda precisa ser conectado ao projeto Supabase. Veja o README para configurar.", true);
      $("login-form").querySelector("button").disabled = true;
      $("show-signup").disabled = true;
      $("sync-status").textContent = "Configuração pendente";
      return;
    }
    $("login-form").addEventListener("submit", handleLogin);
    $("signup-form").addEventListener("submit", handleSignup);
    $("show-signup").addEventListener("click", () => {
      const signup = $("signup-form");
      signup.hidden = !signup.hidden;
      $("show-signup").textContent = signup.hidden ? "Criar uma conta" : "Já tenho uma conta";
      setMessage("auth-message", "");
    });
    $("transaction-form").addEventListener("submit", (event) => {
      submitTransaction(event).catch((error) => setMessage("app-message", error.message, true));
    });
    $("new-transaction").addEventListener("click", () => openTransaction(null));
    const exit = () => {
      logout().catch((error) => setMessage("auth-message", error.message, true));
    };
    $("logout").addEventListener("click", exit);
    $("logout-mobile").addEventListener("click", exit);
    $("google-login").addEventListener("click", loginWithGoogle);
    $("month").addEventListener("change", () => {
      if ($("month").value) { state.month = $("month").value; render(); }
    });
    document.querySelectorAll("[data-wallet]").forEach((button) => {
      button.addEventListener("click", async () => {
        state.wallet = button.dataset.wallet;
        setWalletButtons();
        if (state.wallet === "couple" && !state.profile.household_id) {
          $("couple-dialog").showModal();
          setCoupleStatus();
          return;
        }
        await loadData();
      });
    });
    $("couple-settings").addEventListener("click", () => {
      $("couple-dialog").showModal();
      setCoupleStatus();
    });
    $("couple-form").addEventListener("submit", (event) => {
      joinCouple(event).catch((error) => setMessage("app-message", error.message, true));
    });
    $("create-couple").addEventListener("click", () => {
      createCouple().catch((error) => setMessage("app-message", error.message, true));
    });
    const updateTheme = async (value) => {
      const theme = value === "blue" ? "blue" : "pink";
      applyTheme(theme);
      try {
        await api("/rest/v1/profiles?id=eq." + encodeURIComponent(state.user.id), {
          method: "PATCH", prefer: "return=minimal", body: { theme: theme }
        });
      } catch (error) {
        setMessage("app-message", error.message, true);
      }
    };
    $("theme").addEventListener("change", () => updateTheme($("theme").value));
    $("theme-mobile").addEventListener("change", () => updateTheme($("theme-mobile").value));
    $("view").addEventListener("submit", async (event) => {
      if (event.target.id !== "goal-form") return;
      event.preventDefault();
      const name = $("goal-name").value.trim();
      const target = Number($("goal-target").value);
      if (!name || !Number.isFinite(target) || target <= 0) {
        setMessage("app-message", "Informe o nome e um valor válido para a meta.", true);
        return;
      }
      try {
        await api("/rest/v1/goals", {
          method: "POST", prefer: "return=minimal",
          body: {
            name: name,
            target_amount: target,
            saved_amount: 0,
            household_id: state.wallet === "couple" ? state.profile.household_id : null
          }
        });
        await loadData();
      } catch (error) { setMessage("app-message", error.message, true); }
    });
    $("view").addEventListener("input", handleSearch);
    document.addEventListener("click", (event) => {
      handleClick(event).catch((error) => setMessage("app-message", error.message, true));
    });

    try {
      const hashSession = sessionFromHash();
      if (hashSession) saveSession(hashSession);
      state.session = hashSession || storedSession();
      if (!state.session) return;
      const userResponse = await fetch(baseUrl + "/auth/v1/user", {
        headers: { apikey: anonKey, Authorization: "Bearer " + state.session.access_token }
      });
      if (!userResponse.ok) {
        await refreshSession();
        const retry = await fetch(baseUrl + "/auth/v1/user", {
          headers: { apikey: anonKey, Authorization: "Bearer " + state.session.access_token }
        });
        if (!retry.ok) throw new Error("Sua sessão expirou. Entre novamente.");
        state.user = await retry.json();
      } else {
        state.user = await userResponse.json();
      }
      await loadData();
    } catch (error) {
      saveSession(null);
      showWorkspace(false);
      setMessage("auth-message", error.message, true);
    }
  }

  init().catch((error) => {
    setMessage("auth-message", error.message, true);
  });
}());
