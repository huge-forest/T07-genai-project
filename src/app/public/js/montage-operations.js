const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safe = obj => Object.fromEntries(Object.entries(obj).map(([key,v])=>[key,typeof v==='string'?escape(v):v]));
const kstDate = () => new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export async function initOperations({api,meta,openCall,notify,navigate,refreshCounts}) {
  let GLOSSARY=[], ORDERS=[], TASKS=[], MARKET_PACKS=[], CALENDAR_EVENTS={};
  let canPublish=false, canReview=false, version=0;
  const writable=['admin','reception'].includes(meta?.access?.role);
  const TODAY_ISO=kstDate(), [year,month,day]=TODAY_ISO.split('-').map(Number);
  const today=new Date(year,month-1,day);
  const state={calYear:year,calMonth:month-1,calWeekStart:toIsoDate(new Date(year,month-1,day-today.getDay())),calFilter:'all',calView:'month',knowledgeTab:'auto',marketCategory:'전체',publishSelectedIds:new Set()};
  const getOrderShortLabel = o => o.carModel || o.customerName || o.phone || '통화';
  const getPriceLabel = o => o.price == null ? '견적 미정' : o.price.toLocaleString('ko-KR')+'원';
  const statusBadgeClass = status => status==='확인 필요'?'wds-badge-cautionary':'wds-badge-neutral';
    const KR_HOLIDAYS = {
      '2026-01-01': '신정',
      '2026-02-16': '설날 연휴',
      '2026-02-17': '설날',
      '2026-02-18': '설날 연휴',
      '2026-03-01': '삼일절',
      '2026-03-02': '대체공휴일',
      '2026-05-05': '어린이날',
      '2026-05-24': '부처님오신날',
      '2026-05-25': '대체공휴일',
      '2026-06-06': '현충일',
      '2026-08-15': '광복절',
      '2026-08-17': '대체공휴일',
      '2026-09-24': '추석 연휴',
      '2026-09-25': '추석',
      '2026-09-26': '추석 연휴',
      '2026-10-03': '개천절',
      '2026-10-05': '대체공휴일',
      '2026-10-09': '한글날',
      '2026-12-25': '성탄절',
      '2027-01-01': '신정',
      '2027-02-06': '설날 연휴',
      '2027-02-07': '설날',
      '2027-02-08': '설날 연휴',
      '2027-02-09': '대체공휴일',
      '2027-03-01': '삼일절',
    };

    function renderHome() {
      const remaining = TASKS.filter((t) => !t.done);
      const unreviewed = ORDERS.filter((o) => !o.aiReviewed);
      const todayEvs = CALENDAR_EVENTS[TODAY_ISO] || [];
      const latestAudio = ORDERS.find(order => order.hasAudio);

      return `
        <div class="canvas-inner">
          <div class="page-header">
            <div>
              <h1 class="typo-title-2">오늘의 홈</h1>
              <p class="page-desc">${today.toLocaleDateString('ko-KR', {weekday:'long',year:'numeric',month:'long',day:'numeric'})} · 할일을 체크하고 미검토 통화를 바로 처리하세요</p>
            </div>
            <button class="wds-btn wds-btn-primary-soft wds-btn-sm" id="homePlayHg" type="button">
              ${latestAudio ? getOrderShortLabel(latestAudio) + ' 통화 바로 듣기 ▶' : '최근 통화 열기 ▶'}
            </button>
          </div>

          <div class="kpi-grid">
            <div class="wds-card kpi-card" id="kpiRemaining">
              <div class="kpi-label">남은 할일</div>
              <div class="kpi-val tnum">${remaining.length}<span>건</span></div>
              <div class="kpi-sub">오늘 처리 필요</div>
            </div>
            <div class="wds-card kpi-card" id="kpiCalls">
              <div class="kpi-label">미검토 통화 · 주문</div>
              <div class="kpi-val tnum">${unreviewed.length}<span>건</span></div>
              <div class="kpi-sub">${unreviewed[0] ? `${getOrderShortLabel(unreviewed[0])} →` : '모두 검토 완료'}</div>
            </div>
            <div class="wds-card kpi-card" id="kpiGlossary">
              <div class="kpi-label">공유 지식</div>
              <div class="kpi-val tnum">${GLOSSARY.length}<span>개</span></div>
              <div class="kpi-sub">작업공간 용어집</div>
            </div>
          </div>

          ${taskList()}

          <!-- Secondary Row: Unreviewed Calls + Today Schedule -->
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:16px;">
            <section class="wds-card card-pad">
              <div class="card-head">
                <h2 class="typo-headline-2">방금 온 통화</h2>
                <button class="wds-btn wds-btn-ghost wds-btn-sm" data-goto="orders" type="button">전체</button>
              </div>
              <div style="display:flex; flex-direction:column; gap:10px;">
              ${
                unreviewed.length === 0
                  ? `<p class="typo-label-2" style="color:var(--label-alternative);">모든 통화 주문카드를 확인했습니다.</p>`
                  : unreviewed
                      .map(
                        (o) => `
                  <div data-open-order="${o.id}" style="padding:14px; border-radius:12px; background:var(--bg-alternative); cursor:pointer; display:flex; flex-direction:column; gap:5px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                      <span class="typo-label-1 tnum">${getOrderShortLabel(o)}</span>
                      <div style="display:flex; gap:4px;">
                        ${!o.carModel ? '<span class="wds-badge wds-badge-neutral" style="height:20px; font-size:11px;">차량 미확인</span>' : ''}
                        <span class="wds-badge wds-badge-cautionary" style="height:20px; font-size:11px;">${o.status}</span>
                      </div>
                    </div>
                    <div class="typo-label-2" style="color:var(--label-neutral);">${o.itemTitle} · <strong class="tnum">${getPriceLabel(o)}</strong></div>
                    <div class="typo-caption-1" style="color:var(--primary-normal); font-weight:600; margin-top:2px;">주문카드 · 전사 열기 →</div>
                  </div>
                `
                      )
                      .join('')
              }
              </div>
            </section>

            <section class="wds-card card-pad">
              <div class="card-head">
                <h2 class="typo-headline-2">오늘 매장 일정</h2>
                <button class="wds-btn wds-btn-ghost wds-btn-sm" data-goto="calendar" type="button">캘린더</button>
              </div>
              <div style="display:flex; flex-direction:column; gap:10px;">
                ${todayEvs
                  .map(
                    (ev) => `
                  <div data-open-order="${ev.orderId}" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding:4px 0;">
                    <div>
                      <div class="typo-label-2" style="font-weight:600; color:var(--label-normal);">${ev.title}</div>
                      <div class="typo-caption-1 tnum" style="color:var(--label-alternative);">오늘 ${ev.time}</div>
                    </div>
                    <span class="wds-badge ${ev.type === 'release' ? 'wds-badge-positive' : ev.type === 'parts' ? 'wds-badge-cautionary' : 'wds-badge-neutral'}">${ev.badge}</span>
                  </div>
                `
                  )
                  .join('') || '<span class="typo-caption-1">오늘 등록된 일정이 없습니다.</span>'}
              </div>
            </section>
          </div>
        </div>
      `;
    }
    function toIsoDate(d) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    function renderCalendar() {
      const DOW_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
      const monthTitle = `${state.calYear}년 ${state.calMonth + 1}월`;

      // Build Month Grid (starts Sunday, 35 or 42 cells)
      const firstOfMonth = new Date(state.calYear, state.calMonth, 1);
      const startOffset = firstOfMonth.getDay();
      const gridStart = new Date(state.calYear, state.calMonth, 1 - startOffset);
      const daysInMonth = new Date(state.calYear, state.calMonth + 1, 0).getDate();
      const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

      const monthCells = [];
      for (let i = 0; i < totalCells; i++) {
        const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        const iso = toIsoDate(d);
        const isCurrentMonth = d.getMonth() === state.calMonth;
        const dow = d.getDay();
        const holiday = KR_HOLIDAYS[iso] || null;
        const evs = (CALENDAR_EVENTS[iso] || []).filter((e) => state.calFilter === 'all' || e.type === state.calFilter);
        monthCells.push({ d, iso, isCurrentMonth, dow, holiday, evs, isToday: iso === TODAY_ISO });
      }

      // Build Week Grid (7 real days starting from calWeekStart)
      const [wy, wm, wd] = state.calWeekStart.split('-').map(Number);
      const weekStartDate = new Date(wy, wm - 1, wd);
      const weekEndDate = new Date(wy, wm - 1, wd + 6);
      const weekTitle = `${weekStartDate.getFullYear()}년 ${weekStartDate.getMonth() + 1}월 ${weekStartDate.getDate()}일 – ${weekEndDate.getMonth() + 1}월 ${weekEndDate.getDate()}일`;
      const weekDays = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(wy, wm - 1, wd + i);
        const iso = toIsoDate(d);
        const dow = d.getDay();
        const holiday = KR_HOLIDAYS[iso] || null;
        const evs = (CALENDAR_EVENTS[iso] || []).filter((e) => state.calFilter === 'all' || e.type === state.calFilter);
        weekDays.push({ d, iso, dow, holiday, evs, isToday: iso === TODAY_ISO });
      }

      return `
        <div class="canvas-inner wide">
          <div class="page-header">
            <div>
              <div style="display:flex; align-items:center; gap:12px;">
                <h1 class="typo-title-2 tnum">${state.calView === 'month' ? monthTitle : weekTitle}</h1>
                <div style="display:flex; align-items:center; gap:4px;">
                  <button class="wds-btn wds-btn-outlined wds-btn-sm" style="height:30px; padding:0 9px;" id="calPrevBtn" type="button">←</button>
                  <button class="wds-btn wds-btn-outlined wds-btn-sm" style="height:30px; padding:0 10px;" id="calTodayBtn" type="button">오늘</button>
                  <button class="wds-btn wds-btn-outlined wds-btn-sm" style="height:30px; padding:0 9px;" id="calNextBtn" type="button">→</button>
                </div>
              </div>
              <p class="page-desc">납기, 출고 및 통화 기록을 날짜별로 확인합니다</p>
            </div>

            <div class="wds-segmented">
              <button class="${state.calView === 'month' ? 'active' : ''}" data-cal-view="month" type="button">월간</button>
              <button class="${state.calView === 'week' ? 'active' : ''}" data-cal-view="week" type="button">주간</button>
            </div>
          </div>

          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${[
                { k: 'all', l: '전체' },

                { k: 'parts', l: '납기' },
                { k: 'release', l: '출고' },
                { k: 'call', l: '통화기록' },
              ]
                .map((c) => `<button class="wds-chip ${state.calFilter === c.k ? 'active' : ''}" data-cal-filter="${c.k}" type="button">${c.l}</button>`)
                .join('')}
            </div>
            <span class="typo-caption-1" style="color:var(--label-alternative);"></span>
          </div>

          ${
            state.calView === 'month'
              ? `
            <div class="month-wrap">
              <div class="month-weekdays">
                ${DOW_LABELS.map((lbl, idx) => `<div class="${idx === 0 ? 'sun' : idx === 6 ? 'sat' : ''}">${lbl}</div>`).join('')}
              </div>
              <div class="month-grid">
                ${monthCells
                  .map(
                    (c) => `
                  <div class="month-cell ${!c.isCurrentMonth ? 'other-month' : ''} ${c.isToday ? 'is-today' : ''}">
                    <div class="month-day-top">
                      <span class="day-num tnum ${c.isToday ? 'today-circle' : c.holiday ? 'holiday' : c.dow === 0 ? 'sun' : c.dow === 6 ? 'sat' : ''}">${c.d.getDate()}</span>
                      ${c.holiday ? `<span class="holiday-tag" title="${c.holiday}">${c.holiday}</span>` : ''}
                    </div>
                    ${c.evs
                      .map(
                        (ev) => `
                      <div class="month-ev ${ev.type}" data-open-order="${ev.orderId}" title="${ev.time} ${ev.title}">
                        <span class="tnum" style="opacity:0.65; margin-right:3px;">${ev.time}</span>${ev.title}
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
              : `
            <div class="cal-grid" style="grid-template-columns: repeat(7, minmax(115px, 1fr)); overflow-x:auto;">
              ${weekDays
                .map(
                  (c) => `
                <div class="cal-day ${c.isToday ? 'today' : ''}" style="min-height:360px; padding:12px;">
                  <div style="display:flex; flex-direction:column; gap:2px; padding-bottom:8px; border-bottom:1px solid var(--line-alternative);">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                      <span class="typo-label-1 tnum" style="color:${c.holiday || c.dow === 0 ? 'var(--status-negative)' : c.dow === 6 ? 'var(--primary-normal)' : 'var(--label-normal)'};">
                        ${c.d.getMonth() + 1}/${c.d.getDate()} (${DOW_LABELS[c.dow]})
                      </span>
                      ${c.isToday ? '<span class="wds-badge wds-badge-primary" style="height:20px; font-size:10.5px;">오늘</span>' : ''}
                    </div>
                    ${c.holiday ? `<span class="holiday-tag">${c.holiday}</span>` : ''}
                  </div>
                  ${
                    c.evs.length === 0
                      ? `<span class="typo-caption-1" style="color:var(--label-assistive);">일정 없음</span>`
                      : c.evs
                          .map(
                            (ev) => `
                      <div class="cal-event ${ev.type}" data-open-order="${ev.orderId}">
                        <div style="display:flex; justify-content:space-between;">
                          <span class="typo-caption-1" style="font-weight:700; color:var(--label-alternative);">${ev.badge}</span>
                          <span class="typo-caption-1 tnum" style="color:var(--label-assistive);">${ev.time}</span>
                        </div>
                        <div class="typo-caption-1" style="font-weight:600; color:var(--label-normal); line-height:17px;">${ev.title}</div>
                      </div>
                    `
                          )
                          .join('')
                  }
                </div>
              `
                )
                .join('')}
            </div>
          `
          }
        </div>
      `;
    }

    // =========================================================================
    // VIEW 4: VEHICLES & CUSTOMERS
    // =========================================================================
    function renderVehicles() {
      return `
        <div class="canvas-inner">
          <div class="page-header">
            <div>
              <h1 class="typo-title-2">차량 · 고객</h1>
              <p class="page-desc">차량번호와 연락처별 누적 통화·견적·부품 이력을 조회합니다</p>
            </div>
          </div>

          <div class="inline-add" role="search">
            <input id="vehicleQuery" type="search" aria-label="차량 및 고객 이력 검색" placeholder="차량번호, 차종, 고객 또는 연락처 검색" />
          </div>
          <div class="wds-card">
            <table class="wds-table">
              <thead>
                <tr>
                  <th>연락처 · 고객</th>
                  <th>차량 · 번호</th>
                  <th>최근 문의 · 작업</th>
                  <th>최근 견적</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                ${ORDERS.map(
                  (o) => `
                  <tr class="clickable" data-open-order="${o.id}">
                    <td>
                      <div class="typo-label-1 tnum">${o.phone}</div>
                      <div class="typo-caption-1" style="color:var(--label-alternative);">${o.customerName || '미등록 고객'}</div>
                    </td>
                    <td>
                      <div class="typo-label-2" style="font-weight:600; ${!o.carModel ? 'color:var(--label-alternative); font-weight:500;' : ''}">${o.carModel || '차량 미확인'}</div>
                      <div class="typo-caption-1 tnum" style="color:var(--label-alternative);">${o.plate ? `번호 ${o.plate}` : '번호 미확인'}</div>
                    </td>
                    <td>
                      <div>${o.itemTitle}</div>
                      <div class="typo-caption-1" style="color:var(--label-alternative);">${o.itemSpec}</div>
                    </td>
                    <td class="typo-label-1 tnum" style="${o.price == null ? 'color:var(--label-alternative); font-weight:500;' : ''}">${getPriceLabel(o)}</td>
                    <td><span class="wds-badge ${statusBadgeClass(o.status)}">${o.status}</span></td>
                  </tr>
                `
                ).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // =========================================================================
    // VIEW 5: SHARED KNOWLEDGE (ZERO-FRICTION AUTO-ACCUMULATING + MARKET)
    // =========================================================================
    function renderKnowledge() {
      return `
        <div class="canvas-inner">
          <div class="page-header">
            <div>
              <h1 class="typo-title-2">공유 지식</h1>
              <p class="page-desc">팀이 등록한 현장 표현과 승인된 표준 표기를 관리합니다</p>
            </div>
            <button class="wds-btn wds-btn-outlined wds-btn-sm" id="openPublishBtn" type="button">
              마켓에 공유
            </button>
          </div>

          <div class="wds-card">
            <div class="wds-tabs">
              <button class="wds-tab ${state.knowledgeTab === 'auto' ? 'active' : ''}" data-know-tab="auto" type="button">
                작업공간 용어집 <span class="tnum" style="font-size:12px; color:var(--primary-normal);">${GLOSSARY.length}</span>
              </button>
              <button class="wds-tab ${state.knowledgeTab === 'market' ? 'active' : ''}" data-know-tab="market" type="button">
                용어팩 마켓 <span class="tnum" style="font-size:12px; color:var(--label-alternative);">${MARKET_PACKS.length}</span>
              </button>
            </div>

            ${
              state.knowledgeTab === 'auto'
                ? `
              <div style="padding:20px 24px 24px;">
                <div style="display:flex; align-items:center; justify-content:space-between; padding:13px 16px; border-radius:12px; background:var(--bg-alternative); margin-bottom:18px; gap:12px;">
                  <div class="typo-label-2" style="color:var(--label-neutral);">
                    <strong>공유 지식</strong> · 승인한 용어를 전사와 AI가 참고합니다.
                  </div>
                  <span class="wds-badge wds-badge-positive">실시간 동기화</span>
                </div>

                <table class="wds-table">
                  <thead>
                    <tr>
                      <th>현장 표현 / 오타 보정</th>
                      <th>표준 표기 · AI 해석</th>
                      <th>축적 방식</th>
                      <th>학습 시점</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${GLOSSARY.map(
                      (g) => `
                      <tr data-knowledge-id="${g.id}" tabindex="-1">
                        <td class="typo-label-1">${g.restricted ? '<span class="wds-badge wds-badge-cautionary">개인정보 잠금</span>' : g.spoken}</td>
                        <td>${g.restricted ? '••••' : g.canonical}</td>
                        <td>
                          <span class="wds-badge ${g.private ? 'wds-badge-cautionary' : g.sourceType === '오타 교정 학습' ? 'wds-badge-primary' : g.sourceType === '통화 자동 축적' ? 'wds-badge-positive' : 'wds-badge-neutral'}">${g.sourceType}</span>
                        </td>
                        <td class="typo-caption-1" style="color:var(--label-alternative);">${g.learnedAt}</td>
                        <td style="text-align:right;">
                          ${canReview && g.pending ? `<button class="wds-btn wds-btn-primary-soft wds-btn-sm" data-review-term="${g.id}">검토</button>` : ''}
                          <button class="wds-btn wds-btn-ghost wds-btn-sm" style="height:26px; font-size:12px;" data-del-glossary="${g.id}" type="button">삭제</button>
                        </td>
                      </tr>
                    `
                    ).join('')}
                  </tbody>
                </table>
              </div>
            `
                : `
              <div style="padding:24px; display:flex; flex-direction:column; gap:16px;">
                <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px;">
                  <div style="display:flex; flex-wrap:wrap; gap:6px;">
                    ${['전체', '자동차', '병원·치과', '인테리어·시공', '부동산', '물류·유통']
                      .map(
                        (cat) => `<button class="wds-chip ${state.marketCategory === cat ? 'active' : ''}" data-market-cat="${cat}" type="button">${cat}</button>`
                      )
                      .join('')}
                  </div>
                  <span class="typo-caption-1" style="color:var(--label-alternative);">다양한 업종의 검증된 전사 용어팩을 1클릭 설치</span>
                </div>
                <div class="market-grid">
                  ${MARKET_PACKS.filter((p) => state.marketCategory === '전체' || p.category === state.marketCategory)
                    .map(
                      (p) => `
                    <div class="wds-card pack-card">
                      <div style="display:flex; flex-direction:column; gap:10px;">
                        <div>
                          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;">
                            <span class="wds-badge ${p.category === '자동차' ? 'wds-badge-primary' : 'wds-badge-neutral'}">${p.category}</span>
                            <span class="typo-caption-1 tnum" style="color:var(--label-alternative);">용어 ${p.count}개</span>
                          </div>
                          <div class="typo-headline-2" style="font-size:16px;">${p.title}</div>
                          <div class="typo-caption-1" style="color:var(--label-alternative); margin-top:2px;">아차 용어팩</div>
                        </div>
                        <p class="typo-label-2" style="color:var(--label-alternative); line-height:20px;">${p.desc}</p>
                        <div style="display:flex; flex-wrap:wrap; gap:6px;">
                          ${p.samples.map((s) => `<span class="term-pill">${s}</span>`).join('')}
                        </div>
                      </div>
                      <div style="display:flex; justify-content:flex-end;">
                        ${
                          p.installed
                            ? `<span class="wds-badge wds-badge-positive" style="height:32px; padding:0 12px;">✓ 내 서버에 설치됨</span>`
                            : `<button class="wds-btn wds-btn-primary-soft wds-btn-sm" data-install-pack="${p.id}" type="button">내 서버에 설치</button>`
                        }
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>
            `
            }
          </div>
        </div>
      `;
    }
  function taskList() {
    const remaining=TASKS.filter(task=>!task.done);
    return `
          <section class="wds-card card-pad">
            <div class="card-head">
              <div>
                <h2 class="typo-headline-1">오늘의 할일</h2>
                <p class="typo-caption-1" style="color:var(--label-alternative); margin-top:2px;">클릭해서 바로 완료 체크할 수 있습니다</p>
              </div>
              <span class="wds-badge wds-badge-primary tnum">남은 ${remaining.length}건</span>
            </div>

            <div>
              ${!TASKS.length ? '<p class="typo-caption-1" style="color:var(--label-alternative)">등록된 할일이 없습니다.</p>' : ''}
              ${TASKS.map(
                (t) => `
                <div class="task-row" data-toggle-task="${t.id}">
                  <div class="task-left">
                    <div class="wds-checkbox ${t.done ? 'checked' : ''}">
                      ${t.done ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                    </div>
                    <div>
                      <div class="task-title ${t.done ? 'done' : ''}">${t.title}</div>
                      <div class="task-meta">
                        <span>${t.vehicle}</span>
                        <span>·</span>
                        <span>${t.tag}</span>
                      </div>
                    </div>
                  </div>
                  <span class="task-due" style="${t.due === '지금 바로' && !t.done ? 'color:var(--status-negative);' : ''}">${t.due}</span>
                </div>
              `
              ).join('')}
            </div>

            <form class="inline-add" id="homeAddTaskForm">
              <input type="text" maxlength="200" aria-label="새 할일" id="homeNewTaskInput" placeholder="새 할일을 입력하고 Enter (예: 모비스 HID 재고 재확인)" />
              <button class="wds-btn wds-btn-primary wds-btn-sm" style="height:38px;" type="submit">추가</button>
            </form>
          </section>
    `;
  }
  async function addTask(title,callId=null) {
    await api.post('/api/tasks',{title,callId});
    await refreshCounts?.();
  }
  async function counts() {
    const [tasks,knowledge]=await Promise.all([api.get('/api/tasks'),api.get('/api/glossary')]);
    return {tasks:tasks.tasks.filter(t=>!t.done).length,glossary:knowledge.total};
  }
  function setTasks(data) {
    TASKS=data.tasks.map(t=>safe({...t,vehicle:t.callId?'통화 연결':'매장',tag:t.extracted?'확인 질문':'할일',due:''}));
  }
  async function orders() {
    const result=await api.get('/api/operations/orders');
    return result.orders.map(safe);
  }
  async function calendar(from,to) {
    const {events}=await api.get('/api/calendar',{from,to});
    const days={};
    for(const e of events)(days[e.date]??=[]).push(safe(e));
    return days;
  }
  function calendarBounds() {
    if(state.calView==='month')return [toIsoDate(new Date(state.calYear,state.calMonth, -5)),toIsoDate(new Date(state.calYear,state.calMonth+1,7))];
    const d=new Date(state.calWeekStart+'T12:00:00');
    d.setDate(d.getDate()+6);
    return [state.calWeekStart,toIsoDate(d)];
  }
  async function render(route,root,context=null) {
    const callId=typeof context==='string'?context:null;
    const ticket=++version;

    root.textContent='불러오는 중…';
    try {
      if(route==='home'){
        const [tasks,calls,knowledge,events]=await Promise.all([api.get('/api/tasks'),orders(),api.get('/api/glossary'),calendar(TODAY_ISO,TODAY_ISO)]);
        if(ticket!==version)return;
        setTasks(tasks);ORDERS=calls;GLOSSARY=knowledge.items;CALENDAR_EVENTS=events;
        root.innerHTML=renderHome();
        root.querySelector('#homePlayHg').disabled=!calls.length;
      } else if(route==='calendar'){
        const events=await calendar(...calendarBounds());if(ticket!==version)return;
        CALENDAR_EVENTS=events;root.innerHTML=renderCalendar();
      } else if(route==='vehicles'){
        const calls=await orders();if(ticket!==version)return;
        ORDERS=calls;root.innerHTML=renderVehicles();
        const input=root.querySelector('#vehicleQuery');
        input.addEventListener('input',()=>{
          const q=input.value.trim().toLocaleLowerCase();
          root.querySelectorAll('tbody tr').forEach(row=>{row.hidden=!row.textContent.toLocaleLowerCase().includes(q);});
        });
        if(!calls.length) root.querySelector('tbody').innerHTML='<tr><td colspan="5">등록된 통화가 없습니다.</td></tr>';
      } else if(route==='knowledge'){
        const [knowledge,market]=await Promise.all([api.get('/api/knowledge'),api.get('/api/knowledge-packs')]);if(ticket!==version)return;
        const shareable=new Set(market.shareableIds);
        const restricted=new Set(market.restrictedIds || []);
        canReview=knowledge.canReview;canPublish=market.canPublish;
        GLOSSARY=knowledge.items.filter(g=>g.status!=='archived').map(g=>safe({id:g.id,spoken:g.term,canonical:g.standard,pending:g.pendingCount,sourceType:g.status==='pending'?'승인 대기':g.source||g.kind,learnedAt:g.updatedAt?.slice(0,10),private:!shareable.has(g.id),restricted:restricted.has(g.id)}));
        MARKET_PACKS=market.packs.map(p=>({...safe(p),samples:p.samples.map(escape)}));
        const focusId=context?.get?.('id') || context?.id;
        if(focusId)state.knowledgeTab='auto';
        root.innerHTML=renderKnowledge();
        if(focusId)root.querySelector('[data-knowledge-id="'+CSS.escape(focusId)+'"]')?.focus();
        root.querySelector('#openPublishBtn').disabled=!canPublish;
        root.querySelectorAll('[data-install-pack],[data-del-glossary]').forEach(b=>b.disabled=!canReview);
      } else {
        const result=await api.get('/api/tasks',callId?{callId}:{});if(ticket!==version)return;
        setTasks(result);root.innerHTML=callId?taskList():'<div class="canvas-inner">'+taskList()+'</div>';
      }
      const reload=()=>render(route,root,context);
      const run=fn=>async event=>{try{await fn(event);}catch(e){notify(e.message);}};
      function on(selector,fn) {
        root.querySelectorAll(selector).forEach(el=>{
          el.addEventListener('click',run(()=>fn(el)));
          if(!el.matches('button,a,input,select')){
            el.tabIndex=0;
            el.setAttribute('role',el.hasAttribute('data-toggle-task')?'checkbox':'button');
            if(el.hasAttribute('data-toggle-task'))el.setAttribute('aria-checked',String(Boolean(TASKS.find(t=>t.id===el.dataset.toggleTask)?.done)));
            el.addEventListener('keydown',event=>{
              if(event.key==='Enter'||event.key===' '){event.preventDefault();el.click();}
            });
          }
        });
      }
      on('[data-open-order]',el=>openCall(el.dataset.openOrder));
      on('[data-goto]',el=>navigate(el.dataset.goto));
      on('#kpiRemaining',()=>root.querySelector('.task-row,#homeAddTaskForm')?.scrollIntoView({block:'center'}));on('#kpiGlossary',()=>navigate('knowledge'));on('#kpiCalls',()=>navigate('orders',{status:'draft'}));
      on('#homePlayHg',()=>{
        const recording=ORDERS.find(order=>order.hasAudio);
        if(recording)openCall(recording.id,'card',0);
        else if(ORDERS[0])openCall(ORDERS[0].id);
      });
      on('[data-cal-view]',el=>{state.calView=el.dataset.calView;return reload();});
      on('[data-cal-filter]',el=>{state.calFilter=el.dataset.calFilter;return reload();});
      on('#calPrevBtn,#calNextBtn,#calTodayBtn',el=>{
        const delta=el.id==='calNextBtn'?1:-1;
        const d=el.id==='calTodayBtn'?new Date(today):state.calView==='month'?new Date(state.calYear,state.calMonth+delta,1):new Date(state.calWeekStart+'T12:00:00');
        if(el.id!=='calTodayBtn' && state.calView==='week')d.setDate(d.getDate()+delta*7);
        state.calYear=d.getFullYear();state.calMonth=d.getMonth();d.setDate(d.getDate()-d.getDay());state.calWeekStart=toIsoDate(d);return reload();
      });
      on('[data-know-tab]',el=>{state.knowledgeTab=el.dataset.knowTab;return reload();});
      on('[data-market-cat]',el=>{state.marketCategory=el.dataset.marketCat;return reload();});
      on('[data-install-pack]',async el=>{el.disabled=true;try{await api.post('/api/knowledge-packs/'+encodeURIComponent(el.dataset.installPack)+'/install');await reload();await refreshCounts?.();}finally{el.disabled=false;}});
      on('[data-review-term]',async el=>{
        const id=encodeURIComponent(el.dataset.reviewTerm);
        const {item}=await api.get('/api/knowledge/'+id);
        const revision=item.revisions.find(r=>r.status==='pending');
        if(!revision || !confirm(revision.content.term+' → '+(revision.content.standard||'')+' 제안을 승인하시겠습니까?'))return;
        await api.post('/api/knowledge/'+id+'/revisions/'+encodeURIComponent(revision.id)+'/review',{decision:'approve'});
        await reload();await refreshCounts?.();
      });
      on('[data-del-glossary]',async el=>{if(!confirm('이 용어를 보관하시겠습니까?'))return;await api.del('/api/knowledge/'+encodeURIComponent(el.dataset.delGlossary));await reload();await refreshCounts?.();});
      on('#openPublishBtn',()=>publish(reload));
      if(writable){
        on('[data-toggle-task]',async el=>{
          const id=el.dataset.toggleTask,task=TASKS.find(t=>t.id===id);if(!task)return;
          await api.patch('/api/tasks/'+encodeURIComponent(id),{done:!task.done});
          await reload();await refreshCounts?.();
        });
        root.querySelector('#homeAddTaskForm')?.addEventListener('submit',run(async event=>{
          event.preventDefault();const input=root.querySelector('#homeNewTaskInput'), title=input.value.trim();if(!title)return;
          const submit=event.target.querySelector('button');if(submit.disabled)return;submit.disabled=true;
          try{await addTask(title,callId);await reload();}finally{submit.disabled=false;}
        }));
      }else root.querySelector('#homeAddTaskForm')?.remove();
    }catch(e){if(ticket===version){root.textContent=e.message;const retry=document.createElement('button');retry.className='wds-btn wds-btn-outlined';retry.textContent='다시 시도';retry.onclick=()=>render(route,root,context);root.append(retry);}}
  }
  function publish(reload){
    if(!canPublish)return;
    const modal=document.getElementById('publishModal'), list=modal.querySelector('#publishTermList'), selected=new Set(), eligible=GLOSSARY.filter(g=>!g.private);
    const submit=modal.querySelector('#confirmPublishBtn');
    if (modal.dataset.workspace!==String(meta.access.workspace.id)) {
      modal.querySelector('#publishPackTitle').value=''; modal.querySelector('#publishPackDesc').value='';
      modal.dataset.workspace=String(meta.access.workspace.id);
    }
    function draw(){
      list.innerHTML=GLOSSARY.map(g=>'<label class="publish-term-row'+(g.private?' locked':'')+'"><input type="checkbox" value="'+g.id+'" '+(g.private?'disabled':selected.has(g.id)?'checked':'')+'><span>'+(g.restricted?'•••• → ••••':g.spoken+' → '+g.canonical)+'</span>'+(g.restricted?'<span class="wds-badge wds-badge-cautionary">개인정보 잠금</span>':g.private?'공유 불가':'')+'</label>').join('');
      modal.querySelector('#publishSelectedCount').textContent=selected.size+' / '+eligible.length+'개';submit.disabled=!selected.size;
    }
    list.onchange=e=>{if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);draw();};
    modal.querySelector('#selectAllPublishBtn').onclick=()=>{eligible.forEach(g=>selected.add(g.id));draw();};
    modal.querySelector('#clearAllPublishBtn').onclick=()=>{selected.clear();draw();};
    submit.onclick=async()=>{
      submit.disabled=true;
      try{await api.post('/api/knowledge-packs',{title:modal.querySelector('#publishPackTitle').value.trim()||'현장 용어팩',category:modal.querySelector('#publishPackCategory').value,description:modal.querySelector('#publishPackDesc').value,ids:[...selected]});
        modal.classList.remove('open');state.knowledgeTab='market';state.marketCategory='전체';await reload();notify('용어팩을 게시했습니다.');
      }catch(e){notify(e.message);}finally{submit.disabled=!selected.size;}
    };
    modal.classList.add('open');draw();
  }
  return {render,counts,addTask,tasks:(callId,root)=>render('tasks',root,callId)};
}
