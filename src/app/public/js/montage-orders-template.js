// All dynamic display fields and IDs are escaped by the caller.
const statusBadgeClass = (status) =>
  status === '검토 대기'
    ? 'wds-badge-cautionary'
    : status === '주문 확정'
      ? 'wds-badge-primary'
      : 'wds-badge-neutral';
export function orderList(ORDERS, view, toolbar) {
  const header = `
          <div class="page-header">
            <div>
              <h1 class="typo-title-2">통화 · 주문</h1>
              <p class="page-desc">접수된 통화와 주문카드를 확인하세요. 항목을 클릭하면 녹음·전사·주문카드 상세로 이동합니다</p>
            </div>
            <div class="wds-segmented">
              <button class="${view === 'list' ? 'active' : ''}" data-orders-view="list" type="button">목록</button>
              <button class="${view === 'board' ? 'active' : ''}" data-orders-view="board" type="button">주문보드</button>
            </div>
          </div>
        `;

  if (view === 'board') {
    const cols = [
      ...new Set(['검토 대기', '주문 확정', '출고 완료', '취소', ...ORDERS.map((o) => o.status)]),
    ];
    return `
            <div class="canvas-inner wide">
              ${header}
              ${toolbar}
              <div class="board-grid">
                ${cols
                  .map((colStatus) => {
                    const items = ORDERS.filter((x) => x.status === colStatus);
                    return `
                      <div class="board-col">
                        <div style="display:flex; justify-content:space-between; padding:2px 4px 4px;">
                          <span class="typo-label-1">${colStatus}</span>
                          <span class="typo-caption-1 tnum" style="color:var(--label-alternative);">${items.length}</span>
                        </div>
                        ${items
                          .map(
                            (item) => `
                          <div class="board-card" tabindex="0" role="button" data-open-order="${item.id}">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                              <span class="typo-label-1 tnum">${item.carModel || item.phone || item.title} ${item.carModel && item.plate ? `<span class="tnum" style="color:var(--label-alternative); font-weight:500;">${item.plate}</span>` : ''}</span>
                              ${!item.aiReviewed ? '<span class="wds-badge wds-badge-primary">미검토</span>' : !item.carModel ? '<span class="wds-badge wds-badge-neutral">차량 미확인</span>' : ''}
                            </div>
                            <div class="typo-label-2" style="color:var(--label-neutral);">${item.itemTitle}</div>
                            <div class="typo-caption-1" style="color:var(--label-alternative);">${item.delivery || '일정 미정'}</div>
                            <div style="display:flex; justify-content:space-between; padding-top:8px; margin-top:2px; border-top:1px solid var(--line-alternative);">
                              <span class="typo-caption-1 tnum" style="color:var(--label-assistive);">${item.phone}</span>
                              <span class="typo-label-1 tnum" style="${item.price == null ? 'color:var(--label-alternative); font-weight:500;' : ''}">${item.priceLabel}</span>
                            </div>
                          </div>
                        `,
                          )
                          .join('')}
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          `;
  }

  // Clean Wanted Index Table
  return `
          <div class="canvas-inner">
            ${header}
            ${toolbar}
            <div class="wds-card">
              <table class="wds-table">
                <thead>
                  <tr>
                    <th>발신번호 · 차량</th>
                    <th>문의 품목 · 요청사항</th>
                    <th>통화시각</th>
                    <th>견적</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  ${ORDERS.map(
                    (item) => `
                    <tr class="clickable" tabindex="0" data-open-order="${item.id}">
                      <td>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                          <span class="typo-label-1 tnum">${item.carModel || item.phone || item.title}</span>
                          ${item.carModel && item.plate ? `<span class="typo-caption-1 tnum" style="color:var(--label-alternative);">${item.plate}</span>` : ''}
                          ${!item.carModel ? '<span class="wds-badge wds-badge-neutral" style="height:20px; font-size:11px;">차량 미확인</span>' : !item.plate ? '<span class="wds-badge wds-badge-neutral" style="height:20px; font-size:11px;">번호 미확인</span>' : ''}
                          ${!item.aiReviewed ? '<span class="wds-badge wds-badge-primary" style="height:20px; font-size:11px;">미검토</span>' : ''}
                        </div>
                        <div class="typo-caption-1 tnum" style="color:var(--label-alternative); margin-top:2px;">${item.carModel ? `${item.phone} · ${item.delivery || '일정 미정'}` : `${item.delivery || '일정 미정'}`}</div>
                      </td>
                      <td>
                        <div class="typo-label-2" style="font-weight:600; color:var(--label-normal);">${item.itemTitle}</div>
                        <div class="typo-caption-1" style="color:var(--label-alternative);">${item.itemSpec}</div>
                      </td>
                      <td class="typo-caption-1 tnum" style="color:var(--label-alternative);">${item.date}</td>
                      <td class="typo-label-1 tnum" style="${item.price == null ? 'color:var(--label-alternative); font-weight:500;' : ''}">${item.priceLabel}</td>
                      <td><span class="wds-badge ${statusBadgeClass(item.status)}">${item.status}</span></td>
                    </tr>
                  `,
                  ).join('')}
                </tbody>
              </table>
              ${!ORDERS.length ? '<p class="workspace-empty">표시할 통화가 없습니다.</p>' : ''}
            </div>
          </div>
        `;
}
