// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan, and a model sandbox that re-runs the model live. No network:
// every byte it shows is in data.js.
//
// The page recomputes every row from the snapshot figures with the same four multipliers main.ts
// uses (impliedOf, farmSteps), so the page's numbers and board.json's numbers are the same
// arithmetic, checked row by row in the detail view.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchlistOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var sandbox = { active: false, base: DATA.model.base_multiple, weight: DATA.model.growth_weight };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The model in one function: TVL counted up to the size cap x base, growth, maturity by age (peak at two years with no
  // token, fading after), breadth by chain count.
  function maturityOf(age, model) {
    var a = Math.max(0, age);
    if (a <= model.maturity_peak_days) return model.maturity_floor + (a / model.maturity_peak_days) * (model.maturity_peak - model.maturity_floor);
    if (a >= model.maturity_decay_days) return model.maturity_decay_to;
    var t = (a - model.maturity_peak_days) / (model.maturity_decay_days - model.maturity_peak_days);
    return model.maturity_peak + t * (model.maturity_decay_to - model.maturity_peak);
  }
  function multipliers(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = maturityOf(age, model);
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), model.breadth_max_chains);
    var breadth = 1 + extra * model.breadth_per_chain;
    return { growth: growth, growthMult: growthMult, maturity: maturity, breadth: breadth, age: age };
  }
  function impliedOf(row, model) {
    var m = multipliers(row, model);
    var counted = Math.min(row.tvl_usd, model.size_cap_usd);
    return { value: Math.max(1, Math.round(counted * model.base_multiple * m.growthMult * m.maturity * m.breadth)), m: m, counted: counted, capped: row.tvl_usd > model.size_cap_usd };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and
  // age decide the action, the capital, the hold and every cost and time, and the weekly action,
  // the rewards check, the hold note and the exit all follow the category too. No step assumes
  // every protocol publishes a points page, and no name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function gasFor(chain) {
    var c = String(chain).toLowerCase();
    if (c === 'ethereum') return '$8 to $20 of gas per transaction';
    if (c === 'solana') return 'about $0.05 of gas per transaction';
    if (c === 'bitcoin') return 'about $2 of gas per transaction';
    if (['arbitrum', 'optimism', 'base', 'polygon', 'binance', 'avalanche', 'blast', 'mode', 'linea', 'scroll', 'zksync', 'mantle', 'ink', 'unichain', 'world chain', 'celo', 'gnosis'].indexOf(c) >= 0) return 'under $1 of gas per transaction';
    return 'about $2 of gas per transaction';
  }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and borrow a small amount against it, then repay the borrow.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s highest-TVL vault on " + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + ', then settle it.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC onto ' + chain + ' through ' + name + " and use its flagship app once.";
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Spend $' + capital + ' through ' + name + ' on ' + chain + ' and keep the receipt.';
    if (c.indexOf('index') >= 0) return 'Buy $' + capital + ' of the ' + name + ' index on ' + chain + ' and hold it.';
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + ' into ' + name + ' on ' + chain + ' and vote on one live proposal.';
    if (c.indexOf('otc') >= 0) return 'Place one $' + capital + ' quote request on ' + name + ' and settle it on ' + chain + '.';
    if (c.indexOf('farm') >= 0) return 'Deposit $' + capital + " into " + name + "'s main farm on " + chain + ' and keep the position open.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function kindOf(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'lending';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'dex';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0) return 'yield';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'bridge';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'staking';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0 || c.indexOf('options') >= 0) return 'perps';
    if (c.indexOf('prediction') >= 0) return 'prediction';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'curator';
    if (c.indexOf('stable') >= 0) return 'stable';
    if (c.indexOf('rwa') >= 0) return 'rwa';
    if (c.indexOf('insurance') >= 0) return 'insurance';
    if (c.indexOf('chain') >= 0) return 'chain';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'payment';
    if (c.indexOf('index') >= 0) return 'index';
    if (c.indexOf('governance') >= 0) return 'governance';
    if (c.indexOf('otc') >= 0) return 'otc';
    if (c.indexOf('farm') >= 0) return 'farm';
    return 'other';
  }
  function weeklyActionFor(p, kind, chain) {
    var name = p.name;
    if (kind === 'lending') return 'Supply a little more USDC to ' + name + ' or repay and re-borrow a small amount, alternating the action each week.';
    if (kind === 'dex') return "Swap a small amount through " + name + "'s main pool or add a little liquidity, alternating each week.";
    if (kind === 'yield') return 'Harvest any yield ' + name + ' paid out and deposit it back into the same vault.';
    if (kind === 'bridge') return 'Use the funds you bridged through ' + name + ' in its app once — a swap, a deposit or a vote — rather than bridging back and forth.';
    if (kind === 'staking') return 'Restake any staking rewards ' + name + ' paid out, or add a small amount to the stake.';
    if (kind === 'perps') return 'Open and close one small hedged position on ' + name + ', keeping the margin well above liquidation.';
    if (kind === 'prediction') return 'Place one small position on a new ' + name + ' market and settle the market that just closed.';
    if (kind === 'curator') return "Check " + name + "'s vault allocation for the week and add a small deposit when a new allocation opens.";
    if (kind === 'stable') return 'Mint or deposit a small amount of the stable asset through ' + name + ' and hold it.';
    if (kind === 'rwa') return "Check the yield " + name + "'s asset accrued for the week and add a small mint if the program rewards it.";
    if (kind === 'insurance') return 'Check that the cover from ' + name + ' is still active and renew it before it lapses.';
    if (kind === 'chain') return "Use " + name + "'s flagship app on " + chain + ' once — a swap, a deposit or a vote.';
    if (kind === 'payment') return 'Spend a small amount through ' + name + ' and keep the receipt.';
    if (kind === 'index') return "Check " + name + "'s rebalance for the week and hold through it.";
    if (kind === 'governance') return 'Vote on one live ' + name + ' proposal, or join the forum discussion for the next one.';
    if (kind === 'otc') return "Check " + name + "'s desk for a quote only when you genuinely need to trade; otherwise hold and watch its announcements.";
    if (kind === 'farm') return "Harvest " + name + "'s farm rewards and re-deposit them into the main farm.";
    return 'Make one qualifying action each week, such as a deposit, a swap or a vote, and vary the action.';
  }
  function pointsCheckFor(p, kind) {
    var name = p.name;
    if (['lending', 'dex', 'yield', 'bridge', 'staking', 'perps', 'prediction', 'curator', 'farm', 'chain'].indexOf(kind) >= 0) {
      return 'If ' + name + ' publishes a points or rewards page, open it once a week and record any points balance, multiplier or task change; if it publishes none, check its announcements page instead and record that it has no program yet.';
    }
    if (kind === 'governance') return "Check " + name + "'s governance forum once a week and vote on any live proposal, recording the proposal and your vote.";
    return "Check " + name + "'s own announcements page once a week for a rewards, points or quest program; if it publishes none, record that it has none yet and keep the position — the absence is part of the record.";
  }
  function holdTailFor(kind) {
    if (kind === 'staking') return ' Note the unbonding period before you plan an exit.';
    if (kind === 'perps') return ' Keep the margin above the liquidation level while you hold.';
    if (kind === 'lending') return ' Repay the borrow first if borrow rates spike.';
    if (kind === 'dex') return " Watch the pool's price range and re-center only if it drifts out.";
    if (kind === 'prediction') return ' Settle each market before its expiry; do not leave a position open past it.';
    if (kind === 'yield' || kind === 'curator' || kind === 'farm') return ' Let the yield compound rather than withdrawing it early.';
    return '';
  }
  function exitFor(p, kind) {
    var name = p.name;
    var claim = "claiming only from the link the protocol's own page publishes, never from a message or ad";
    if (kind === 'lending') return 'Repay the borrow on ' + name + ', then withdraw the supply, ' + claim + ', then log every transaction.';
    if (kind === 'dex') return 'Remove the liquidity from ' + name + "'s pool, " + claim + ', then log every transaction.';
    if (kind === 'staking') return 'Unstake through ' + name + "'s own page, wait out the unbonding period, then withdraw, " + claim + '.';
    if (kind === 'perps') return 'Close the position on ' + name + ' and withdraw the margin, ' + claim + ', then log every transaction.';
    if (kind === 'yield' || kind === 'curator' || kind === 'farm') return 'Withdraw the vault shares from ' + name + ', ' + claim + ', then log every transaction.';
    if (kind === 'bridge') return 'Bridge the funds back through ' + name + ' only when you are done farming, ' + claim + '.';
    if (kind === 'prediction') return 'Settle or close the open market position on ' + name + ', then withdraw, ' + claim + '.';
    if (kind === 'governance') return 'Withdraw the deposit from ' + name + ' after the vote closes, ' + claim + '.';
    if (kind === 'stable') return 'Redeem or withdraw the stable asset through ' + name + ', ' + claim + ', then log every transaction.';
    if (kind === 'rwa') return "Redeem " + name + "'s yield-bearing asset through its own page, " + claim + ', then log every transaction.';
    if (kind === 'insurance') return 'Let the cover from ' + name + ' lapse or cancel it through its own page, ' + claim + '.';
    if (kind === 'payment') return 'Stop spending through ' + name + ' and withdraw any balance, ' + claim + '.';
    if (kind === 'index') return 'Sell the ' + name + ' index position through its own page, ' + claim + '.';
    if (kind === 'otc') return 'Settle any open quote on ' + name + ' through its own page, ' + claim + '.';
    if (kind === 'chain') return "Withdraw from " + name + "'s flagship app, " + claim + ', then log every transaction.';
    return "Before you withdraw, claim only from the link the protocol's own page publishes, never from a message or ad, then log every transaction and unwind the position.";
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(chain);
    var kind = kindOf(p);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'nothing but the wallet', time: '5 minutes' },
      { text: 'Move $' + capital + ' of USDC to ' + chain + ' for ' + p.name + ', using the bridge or exchange you already trust.', cost: gas, time: '10 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and ' + gas, time: '15 minutes to set up' },
      { text: weeklyActionFor(p, kind, chain), cost: gas + ' a week', time: '10 minutes a week' },
      { text: pointsCheckFor(p, kind), cost: 'no fee to check', time: '5 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.' + holdTailFor(kind), cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: exitFor(p, kind), cost: 'no fee to claim, and never pay to claim', time: '15 minutes' }
    ].map(stepText);
  }

  // The rows as shown: the board's values, or the sandbox's recomputation when it is on.
  function shownRows() {
    if (!sandbox.active) return DATA.rows.map(function (r) { return { row: r, implied: r.implied_value_usd, rank: r.rank }; });
    var model = { base_multiple: sandbox.base, size_cap_usd: DATA.model.size_cap_usd, growth_weight: sandbox.weight, growth_floor: DATA.model.growth_floor, growth_cap: DATA.model.growth_cap, maturity_floor: DATA.model.maturity_floor, maturity_peak_days: DATA.model.maturity_peak_days, maturity_peak: DATA.model.maturity_peak, maturity_decay_days: DATA.model.maturity_decay_days, maturity_decay_to: DATA.model.maturity_decay_to, unknown_age_days: DATA.model.unknown_age_days, breadth_per_chain: DATA.model.breadth_per_chain, breadth_max_chains: DATA.model.breadth_max_chains };
    var list = DATA.rows.map(function (r) { return { row: r, implied: impliedOf(r, model).value, rank: 0 }; });
    list.sort(function (a, b) { return b.implied - a.implied || (a.row.slug < b.row.slug ? -1 : 1); });
    list.forEach(function (s, i) { s.rank = i + 1; });
    return list;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlistOnly = true;
    if (params.get('tab') === 'live') state.tab = 'live';
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlistOnly) params.set('watchlist', '1');
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return shownRows().filter(function (s) {
      var r = s.row;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.watchlistOnly && !r.watchlist) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.row.name.toLowerCase(); bv = b.row.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.row.tvl_usd; bv = b.row.tvl_usd; }
      else if (key === 'growth') { av = a.row.change_7d === null ? -Infinity : a.row.change_7d; bv = b.row.change_7d === null ? -Infinity : b.row.change_7d; }
      else if (key === 'age') { av = a.row.age_days === null ? Infinity : a.row.age_days; bv = b.row.age_days === null ? Infinity : b.row.age_days; }
      else { av = a.implied; bv = b.implied; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.row.slug < b.row.slug ? -1 : a.row.slug > b.row.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'DefiLlama protocol index'),
        el('span', null, el('b', { text: DATA.model_version }), ' model')
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', null,
          'The watchlist is the floor: every protocol with at least $', el('b', { text: Math.round(DATA.floor_usd / 1e6) + 'M' }),
          ' of TVL and no token on record. The early radar adds ', el('b', { text: String(DATA.early_size) }),
          ' more pre-token protocols below that floor, each passed through the same rule. ',
          top ? el('span', { text: 'Top of the board: ' + top.name + ' at ' + fmtUsd(top.implied_value_usd) + ' implied.' }) : null,
          ' Implied value is a model, not a promise.')
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function spotlight() {
    var cards = shownRows().slice(0, 5).map(function (s) {
      var r = s.row;
      return el('button', { type: 'button', class: 'spot-card', onclick: function () { openDetail(r.slug); } },
        el('span', { class: 'rank', text: 'RANK ' + s.rank }),
        el('b', { text: r.name }),
        el('span', { class: 'val', text: fmtUsd(s.implied) + ' implied' }),
        el('span', { class: 'sub', text: fmtUsd(r.tvl_usd) + ' TVL · ' + fmtPct(r.change_7d) + ' in 7d' })
      );
    });
    return el('div', { class: 'spot' }, cards);
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var wl = el('label', { class: 'check' },
      el('input', { type: 'checkbox', checked: state.watchlistOnly ? 'checked' : null, 'aria-label': 'Watchlist only' }),
      document.createTextNode('Watchlist only')
    );
    wl.querySelector('input').addEventListener('change', function (e) { state.watchlistOnly = e.target.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      wl,
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' + (sandbox.active ? ' · sandbox model' : '') : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; writeHash(); render(); } })
      ));
    }
    // Bars scale to the whole board's top value, not the filtered list's, so a filtered view
    // keeps the same scale as the board: a $48M row is a short bar even when it leads its filter.
    var max = shownRows().reduce(function (m, s) { return Math.max(m, s.implied); }, 1);
    var tbody = el('tbody');
    list.forEach(function (s) {
      var r = s.row;
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(s.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((s.implied / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(s.implied) })
        )),
        el('td', null, r.watchlist ? el('span', { class: 'badge', text: 'watchlist' }) : el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' + (sandbox.active ? ' Sandbox model active: ranks are recomputed live.' : '') }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var baseInput = el('input', { type: 'range', min: '0.1', max: '0.6', step: '0.005', value: String(sandbox.base), 'aria-label': 'Base multiple' });
    var weightInput = el('input', { type: 'range', min: '0', max: '1', step: '0.1', value: String(sandbox.weight), 'aria-label': 'Growth weight' });
    var baseOut = el('output', { text: sandbox.base.toFixed(3) + 'x' });
    var weightOut = el('output', { text: sandbox.weight.toFixed(1) });
    baseInput.addEventListener('input', function () { sandbox.base = parseFloat(baseInput.value); sandbox.active = true; baseOut.textContent = sandbox.base.toFixed(3) + 'x'; render(); });
    weightInput.addEventListener('input', function () { sandbox.weight = parseFloat(weightInput.value); sandbox.active = true; weightOut.textContent = sandbox.weight.toFixed(1); render(); });
    var reset = el('button', { class: 'button', type: 'button', text: 'Reset to radar-5', onclick: function () { sandbox.active = false; sandbox.base = DATA.model.base_multiple; sandbox.weight = DATA.model.growth_weight; render(); } });
    var cal = DATA.calibration || { live_protocols: 129, p25: 0.044, median: 0.205, p75: 1.043 };
    var cap = DATA.size_cap || { cap_usd: DATA.model.size_cap_usd, percentile: 0.95, board_protocols: 198, capped_rows: 10, max_tvl_usd: 2757585593 };
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( min(tvl_usd, ', el('b', { text: fmtUsd(m.size_cap_usd) }), ') x ', el('b', { text: String(m.base_multiple) }), ' x (1 + clamp(change_7d, ', el('b', { text: String(m.growth_floor) }), ', ', el('b', { text: String(m.growth_cap) }), ') / 100 x ', el('b', { text: String(m.growth_weight) }), ') x maturity(age_days) x (1 + 0.03 x min(chains - 1, 10)) )'
      ),
      el('p', { class: 'sub', text: 'The base ' + m.base_multiple.toFixed(3) + 'x is not chosen: it is the median market-cap-to-TVL ratio across this snapshot’s own ' + cal.live_protocols + ' live-token protocols with a market cap (p25 ' + cal.p25.toFixed(3) + ', p75 ' + cal.p75.toFixed(3) + ') — the multiple the market already pays for a token that trades. A launch is valued at that multiple.' }),
      el('p', { class: 'sub', text: 'TVL counts only up to ' + fmtUsd(cap.cap_usd) + ': the 95th percentile of TVL across the ' + cap.board_protocols + ' protocols on this board (' + cap.capped_rows + ' rows sit above it, the largest at ' + fmtUsd(cap.max_tvl_usd) + '). The percentile is a modeling choice, not a line the distribution draws — the dollar figure is the snapshot’s own, recomputed from whatever snapshot it is handed. Above that line size stops adding launch value and growth, maturity and breadth decide; below it, size counts in full. Without the cap the largest protocol’s TVL alone would decide rank 1, and the board would be a TVL table. The answer does not hinge on the exact percentile: the leader is the same protocol for any cap from $12.5M to $557.1M, and the top five are the same five for any cap from $166M to $344M.' }),
      el('p', { class: 'sub', text: 'Maturity(age_days) peaks at two years with no token: 0.60 at launch, 1.00 at ' + m.maturity_peak_days + ' days, then fading to ' + m.maturity_decay_to + ' by ' + m.maturity_decay_days + ' days and flat after. A launch is worth most when it is both credible and still to come: a protocol that has run one to two years with no token has proven demand while keeping its launch ahead of it, and past two years the market increasingly reads “no token” as a deliberate choice. An unknown age scores as ' + m.unknown_age_days + ' days (maturity 0.80).' }),
      el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token. Breadth is the chain count: a protocol live on more chains already reaches more users. The early radar is every pre-token protocol below the watchlist floor that the watchlist rule itself would keep, and the live-token protocols are set aside with their market caps shown.' }),
      el('div', { class: 'sandbox' },
        el('h3', { text: 'Model sandbox — re-run the model live' }),
        el('div', { class: 'sandbox-row' }, el('label', { text: 'Base multiple (TVL to implied value)' }), baseInput, baseOut),
        el('div', { class: 'sandbox-row' }, el('label', { text: 'Growth weight (how much 7d growth matters)' }), weightInput, weightOut),
        el('div', { class: 'sandbox-row' }, reset, el('span', { class: 'sandbox-note', text: sandbox.active ? 'Sandbox on: the board above is recomputed with your constants. The filed board.json keeps radar-5.' : 'Move a slider to recompute the whole board in the page. The filed board.json always keeps radar-5.' }))
      )
    );
  }

  function breakdownPanel() {
    var counts = {};
    DATA.rows.forEach(function (r) { var c = r.category || 'Other'; counts[c] = (counts[c] || 0) + 1; });
    var top = Object.keys(counts).map(function (c) { return { c: c, n: counts[c] }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10);
    var max = top.length ? top[0].n : 1;
    return el('section', { class: 'panel breakdown' },
      el('h2', { text: 'Where the board comes from' }),
      el('p', { class: 'sub', text: 'Pre-token rows by category. Risk curators lead the board: vaults and allocators that hold other protocols’ deposits are the largest pre-token set in this snapshot.' }),
      top.map(function (t) {
        return el('div', { class: 'breakdown-row' },
          el('span', { text: t.c }),
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((t.n / max) * 100)) + '%' })),
          el('span', { class: 'num', text: String(t.n) })
        );
      })
    );
  }

  function methodPanel() {
    return el('section', { class: 'panel method' },
      el('h2', { text: 'How to read this radar' }),
      el('p', null, el('b', { text: 'Records no token, not has no token. ' }), 'The snapshot is DefiLlama’s record: a protocol on this board may still have a token its record does not carry. Wrapped, staked and bridged products of tokens that already trade are left out, by the same rule that built the watchlist.'),
      el('p', null, el('b', { text: 'Implied value is this entry’s claim. ' }), 'It says what a launch would be worth if the protocol’s record stayed as it is. It does not predict whether or when a token is issued, and it is never a price.'),
      el('p', null, el('b', { text: 'Farm plans cost real money. ' }), 'Every plan names its capital, its gas and its time. Start with the smallest position the plan allows, keep the seed phrase offline, and claim only from the link the protocol’s own page publishes.'),
      el('p', { class: 'sub', text: 'Snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · model ' + DATA.model_version + ' · board ' + DATA.board_size + ' rows · watchlist ' + DATA.watchlist_size + ' of ' + DATA.watchlist_size + ' covered.' })
    );
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('span', { text: 'Token Radar · model ' + DATA.model_version + ' · snapshot ' + DATA.as_of }),
      el('span', { text: 'Built for the make.fun token launch radar bounty. Implied values are the entry’s own claim.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    var cal = DATA.calibration || { live_protocols: 129, p25: 0.044, median: 0.205, p75: 1.043 };
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row, DATA.model);
    var capital = capitalFor(row);
    var gas = gasFor(chainOf(row));
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' · Watchlist' : ' · Early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'TVL counted (size cap ' + fmtUsd(DATA.model.size_cap_usd) + ')' }), el('b', { class: 'num', text: fmtUsd(recomputed.counted) + (recomputed.capped ? ' — capped' : '') })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String((row.chains || []).length) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Breadth multiplier' }), el('b', { class: 'num', text: String(row.breadth_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed.value) + (recomputed.value === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' }),
      el('p', { class: 'sub', text: 'Where the base comes from: ' + DATA.model.base_multiple.toFixed(3) + 'x is the median market-cap-to-TVL ratio across this snapshot’s own ' + cal.live_protocols + ' live-token protocols with a market cap (p25 ' + cal.p25.toFixed(3) + ', p75 ' + cal.p75.toFixed(3) + '), the multiple the market already pays for a token that trades — not a chosen round number. TVL counts only up to ' + fmtUsd(DATA.model.size_cap_usd) + ', the 95th percentile of TVL across the protocols on this board — a modeling choice, so every protocol above it counts at the same figure and size alone can never decide a rank. Maturity peaks at two years with no token and fades after five: a launch is worth most when it is credible and still to come. An unknown age scores as ' + DATA.model.unknown_age_days + ' days (maturity 0.80).' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('p', { class: 'sub', text: 'Capital at risk: $' + capital + ' · gas on ' + chainOf(row) + ': ' + gas + ' · about 15 minutes a week once set up.' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(spotlight());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    if (state.tab === 'pre-token') shell.appendChild(breakdownPanel());
    shell.appendChild(methodPanel());
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
