// Drag rows to reorder them, within one list or between several (mouse, touch, pen).
// Rows need class "role" and a .grip button. The grip also takes the arrow keys.
//
// onDrop(from, to): each is {list, index}; `to.index` is the position after removal.
// The caller updates its data and renders again.

export function sortable(lists, onDrop) {
  const rowsOf = (list) => [...list.children].filter((c) => c.classList.contains('role'));
  let drag = null;

  function down(e) {
    const row = e.target.closest('.role');
    if (!row || e.button !== 0 || drag) return;
    const grip = e.target.closest('.grip');
    if (!grip && e.target.closest('input, select, label, button, a')) return;
    // On touch, only the grip starts a drag so the page can still scroll.
    if (e.pointerType !== 'mouse' && !grip) return;
    const list = e.currentTarget;
    const rect = row.getBoundingClientRect();
    drag = {
      row, from: { list, index: rowsOf(list).indexOf(row) },
      x: e.clientX, y: e.clientY, offX: e.clientX - rect.left, offY: e.clientY - rect.top,
      width: rect.width, floating: null, over: null,
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    if (!grip) e.preventDefault();
  }

  function move(e) {
    if (!drag.floating) {
      if (!drag.row.isConnected) { finish(); return; } // the list was redrawn under us
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      const copy = drag.row.cloneNode(true);
      // cloneNode doesn't copy what is chosen in a select.
      const picked = drag.row.querySelectorAll('select');
      copy.querySelectorAll('select').forEach((s, i) => { s.value = picked[i].value; });
      copy.classList.add('floating');
      copy.style.width = drag.width + 'px';
      document.body.append(copy);
      drag.floating = copy;
      drag.row.classList.add('ghost');
      document.body.classList.add('dragging');
    }
    drag.floating.style.left = e.clientX - drag.offX + 'px';
    drag.floating.style.top = e.clientY - drag.offY + 'px';

    if (e.clientY < 60) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);

    drag.over = lists.find((l) => {
      const r = l.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 10;
    }) || null;
    for (const l of lists) l.classList.toggle('drop-target', l === drag.over);
    if (!drag.over) return;
    const before = rowsOf(drag.over).find((it) => {
      if (it === drag.row) return false;
      const r = it.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    if (before) drag.over.insertBefore(drag.row, before);
    else drag.over.append(drag.row);
  }

  function finish() {
    const d = drag;
    drag = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    d.floating?.remove();
    d.row.classList.remove('ghost');
    document.body.classList.remove('dragging');
    for (const l of lists) l.classList.remove('drop-target');
    return d;
  }

  function up() {
    const d = finish();
    if (!d.floating) return;
    // Dropped outside every list: report the old position so the caller puts it back.
    onDrop(d.from, d.over ? { list: d.over, index: rowsOf(d.over).indexOf(d.row) } : d.from);
  }

  function cancel() {
    const d = finish();
    if (d.floating) onDrop(d.from, d.from);
  }

  function key(e) {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step || !e.target.closest('.grip')) return;
    e.preventDefault();
    const list = e.currentTarget;
    const rows = rowsOf(list);
    const index = rows.indexOf(e.target.closest('.role'));
    const to = index + step;
    if (to < 0 || to >= rows.length) return;
    onDrop({ list, index }, { list, index: to });
    rowsOf(list)[to]?.querySelector('.grip')?.focus();
  }

  for (const l of lists) {
    l.addEventListener('pointerdown', down);
    l.addEventListener('keydown', key);
  }
}
