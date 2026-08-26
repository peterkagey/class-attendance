let students = [];
let meetingHeaders = [];
let prompts = [];
let currentClassId = new URLSearchParams(location.search).get('class');

fetchJson('classes.json')
  .then(classes => {
    const selector = document.getElementById('class-picker');
    const selectedClass = classes.find(classInfo => classInfo.id === currentClassId) ?? classes[0];
    currentClassId = selectedClass.id;
    classes.forEach(classInfo => {
      const link = document.createElement('a');
      link.href = `?class=${encodeURIComponent(classInfo.id)}`;
      link.textContent = classInfo.label;
      link.className = classInfo.id === currentClassId ? 'active' : '';
      selector.appendChild(link);
    });
    return fetchJson(selectedClass.data);
  })
  .then(data => {
    students = data.students;
    prompts = data.prompts;
    const headers = data.meetings.map(([label]) => label);
    const head = document.getElementById('sheet-head');
    const body = document.getElementById('sheet-body');
    const sheet = document.getElementById('sheet');

    const columns = document.createElement('colgroup');
    const nameColumn = document.createElement('col');
    nameColumn.className = 'name-column';
    columns.appendChild(nameColumn);
    headers.forEach((_, index) => {
      const column = document.createElement('col');
      column.className = 'meeting-column';
      column.dataset.columnIndex = index;
      columns.appendChild(column);
    });
    sheet.prepend(columns);

    const headerRow = document.createElement('tr');
    const nameHeader = document.createElement('th');
    const shuffleButton = document.createElement('button');
    shuffleButton.type = 'button';
    shuffleButton.className = 'shuffle-button';
    shuffleButton.textContent = '🔀';
    shuffleButton.title = 'Randomize student order';
    shuffleButton.addEventListener('click', shuffleRows);
    nameHeader.scope = 'col';
    nameHeader.append(shuffleButton, document.createTextNode(' Name'));
    headerRow.appendChild(nameHeader);
    const groups = [];
    headers.forEach((label, index) => {
      const week = label.replace(/^W/, '').replace(/(Mo|Tu|We|Th|Fr)$/, '');
      const currentGroup = groups[groups.length - 1];
      if (!currentGroup || currentGroup.label !== week) {
        groups.push({ label: week, indexes: [index] });
      } else {
        currentGroup.indexes.push(index);
      }
    });

    groups.forEach(group => {
      const header = document.createElement('th');
      const label = document.createElement('span');
      const prompt = createPromptCell(group.indexes[0]);
      header.scope = 'col';
      header.colSpan = group.indexes.length;
      label.textContent = group.label;
      header.append(label, document.createElement('br'), prompt);
      meetingHeaders.push({ label, prompt, group });
      headerRow.appendChild(header);
    });
    head.appendChild(headerRow);

    data.students.forEach((student, studentIndex) => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.className = 'student-name-cell';
      name.tabIndex = 0;
      name.dataset.studentIndex = studentIndex;
      name.textContent = student.name;
      name.addEventListener('click', () => selectStudent(studentIndex));
      name.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const direction = event.key === 'ArrowUp' ? -1 : 1;
        const currentRow = event.currentTarget.closest('tr');
        const nextRow = direction === 1
          ? currentRow.nextElementSibling
          : currentRow.previousElementSibling;
        const nextName = nextRow?.querySelector('.student-name-cell');
        if (!nextName) return;
        const nextIndex = Number(nextName.dataset.studentIndex);
        selectStudent(nextIndex);
        nextName.focus();
      });
      row.appendChild(name);

      headers.forEach((_, index) => {
        const cell = document.createElement('td');
        const record = student.attendance[index] ?? { status: 0, note: '' };
        cell.className = 'attendance-cell';
        cell.dataset.columnIndex = index;
        cell.contentEditable = 'true';
        cell.spellcheck = false;
        setCellValue(cell, record, data.statuses);
        cell.addEventListener('click', () => showStudentInfo(
          student, Number(cell.dataset.status)
        ));

        cell.addEventListener('focus', () => revealColumns([index], headers[index]));
        cell.addEventListener('blur', () => saveCell(cell, student, studentIndex, index));
        cell.addEventListener('keydown', event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            const nextCell = cell.closest('tr')?.nextElementSibling
              ?.querySelector(`td[data-column-index="${index}"]`);
            cell.blur();
            nextCell?.focus();
          }
        });
        cell.addEventListener('contextmenu', event => {
          event.preventDefault();
          revealColumns([index], headers[index]);
          const currentStatus = Number(cell.dataset.status);
          const nextStatus = (currentStatus + 1) % data.statuses.length;
          const nextRecord = { note: cell.textContent.trim(), status: nextStatus };
          setCellValue(cell, nextRecord, data.statuses);
          showStudentInfo(student, nextStatus);
          saveCell(cell, student, studentIndex, index, nextRecord);
        });
        row.appendChild(cell);
      });
      body.appendChild(row);
    });

    let initialColumnIndex = -1;
    headers.forEach((_, index) => {
      if (data.students.some(student => (student.attendance[index]?.status ?? 0) !== 0)) {
        initialColumnIndex = index;
      }
    });
    if (initialColumnIndex >= 0) {
      revealColumns([initialColumnIndex], headers[initialColumnIndex]);
    }
    renderStudentMap(data.students);
  });

function fetchJson(path) {
  return fetch(`${path}?v=${Date.now()}`, { cache: 'no-store' })
    .then(response => {
      if (!response.ok) throw new Error(`Could not load ${path}`);
      return response.json();
    });
}

function shuffleRows() {
  const body = document.getElementById('sheet-body');
  const rows = [...body.rows];
  for (let index = rows.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [rows[index], rows[randomIndex]] = [rows[randomIndex], rows[index]];
  }
  rows.forEach(row => body.appendChild(row));
}

function renderStudentMap(students) {
  const map = document.getElementById('bottom-right');
  map.style.position = 'relative';
  map.style.overflow = 'hidden';
  map.replaceChildren();
  students.forEach((student, studentIndex) => {
    student.position = normalizePosition(student.position);
    const marker = document.createElement('span');
    const initials = student.name
      .split(/\s+/)
      .map(part => part[0])
      .join('');
    marker.className = 'student-marker';
    marker.dataset.studentIndex = studentIndex;
    marker.textContent = initials;
    marker.title = student.name;
    marker.style.position = 'absolute';
    marker.style.display = 'grid';
    marker.style.transform = 'translate(-50%, -50%)';
    marker.style.placeItems = 'center';
    marker.style.border = '1px solid #5d7890';
    marker.style.borderRadius = '50%';
    marker.style.background = '#ffffffaa';
    marker.style.color = '#234';
    marker.style.fontWeight = 'bold';
    marker.style.left = `${student.position[0] * 100}%`;
    marker.style.top = `${student.position[1] * 100}%`;
    marker.addEventListener('click', () => selectStudent(studentIndex));
    marker.addEventListener('pointerdown', event => {
      event.preventDefault();
      marker.setPointerCapture(event.pointerId);
      marker.classList.add('dragging');
      const moveMarker = moveEvent => {
        const bounds = map.getBoundingClientRect();
        const position = normalizePosition([
          (moveEvent.clientX - bounds.left) / bounds.width,
          (moveEvent.clientY - bounds.top) / bounds.height
        ]);
        student.position = position;
        marker.style.left = `${position[0] * 100}%`;
        marker.style.top = `${position[1] * 100}%`;
      };
      const stopDragging = () => {
        marker.classList.remove('dragging');
        marker.removeEventListener('pointermove', moveMarker);
        marker.removeEventListener('pointerup', stopDragging);
        saveStudentPosition(studentIndex, student.position);
      };
      marker.addEventListener('pointermove', moveMarker);
      marker.addEventListener('pointerup', stopDragging);
    });
    map.appendChild(marker);
  });
}

function clamp(value) {
  return Math.max(0, Math.min(1, value));
}

function normalizePosition(position) {
  return position.map(value => Number((Math.round(clamp(value) / 0.025) * 0.025).toFixed(2)));
}

async function saveStudentPosition(studentIndex, position) {
  position = normalizePosition(position);
  try {
    const response = await fetch('/api/update-position', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: currentClassId, studentIndex, position })
    });
    if (!response.ok) throw new Error('Save failed');
  } catch (error) {
    console.error(error);
  }
}

function revealColumns(columnIndexes, activeLabel = null) {
  document.getElementById('sheet').classList.add('has-revealed-column');
  meetingHeaders.forEach(({ label, prompt, group }) => {
    label.textContent = group.label;
    prompt.classList.remove('active');
  });
  const activeHeader = meetingHeaders.find(({ group }) =>
    group.indexes.includes(columnIndexes[0])
  );
  if (activeHeader) {
    activeHeader.label.textContent = activeLabel ?? activeHeader.group.label;
    activeHeader.prompt.dataset.meetingIndex = columnIndexes[0];
    activeHeader.prompt.textContent = promptDisplay(columnIndexes[0]);
    activeHeader.prompt.dataset.placeholder = hasPrompt(columnIndexes[0]) ? 'false' : 'true';
    activeHeader.prompt.dataset.dirty = 'false';
    activeHeader.prompt.classList.add('active');
  }
  document.querySelectorAll('.meeting-column.revealed-column').forEach(column => {
    column.classList.remove('revealed-column');
  });
  document.querySelectorAll('.attendance-cell.revealed').forEach(cell => {
    cell.classList.remove('revealed');
    cell.classList.remove('revealed-column');
  });
  columnIndexes.forEach(columnIndex => {
    document.querySelector(`.meeting-column[data-column-index="${columnIndex}"]`)
      .classList.add('revealed-column');
    document.querySelectorAll(`[data-column-index="${columnIndex}"]`).forEach(cell => {
      cell.classList.add('revealed');
      cell.classList.add('revealed-column');
    });
  });
}

function selectStudent(studentIndex) {
  const student = students[studentIndex];
  showStudentInfo(student, null);
  const nameCell = document.querySelector(
    `.student-name-cell[data-student-index="${studentIndex}"]`
  );
  nameCell?.classList.add('selected');
}

function hasPrompt(meetingIndex) {
  return typeof prompts[meetingIndex] === 'string' && prompts[meetingIndex].trim() !== '';
}

function promptDisplay(meetingIndex) {
  return hasPrompt(meetingIndex) ? prompts[meetingIndex] : '[Question prompt ...]';
}

function createPromptCell(meetingIndex) {
  const prompt = document.createElement('span');
  prompt.className = 'header-prompt';
  prompt.contentEditable = 'true';
  prompt.spellcheck = false;
  prompt.dataset.meetingIndex = meetingIndex;
  prompt.textContent = promptDisplay(meetingIndex);
  prompt.dataset.placeholder = hasPrompt(meetingIndex) ? 'false' : 'true';
  prompt.dataset.dirty = 'false';
  prompt.addEventListener('click', event => event.stopPropagation());
  prompt.addEventListener('input', () => {
    prompt.dataset.dirty = 'true';
  });
  prompt.addEventListener('blur', () => savePrompt(prompt, Number(prompt.dataset.meetingIndex)));
  prompt.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      prompt.blur();
    }
  });
  return prompt;
}

function setCellValue(cell, record, statuses) {
  cell.textContent = record.note;
  cell.dataset.status = record.status;
  cell.classList.remove('status-0', 'status-1', 'status-2', 'status-3');
  cell.classList.add(`status-${record.status}`);
  cell.title = statuses[record.status];
}

function showStudentInfo(student, status) {
  document.querySelectorAll('.student-name-cell.selected').forEach(cell => {
    cell.classList.remove('selected');
  });
  document.querySelectorAll('.student-marker.selected').forEach(marker => {
    marker.classList.remove('selected');
  });
  document.querySelector(`.student-marker[data-student-index="${students.indexOf(student)}"]`)
    ?.classList.add('selected');
  document.getElementById('info-name').textContent = student.name;
  const photo = document.getElementById('info-photo');
  photo.src = student.photo;
  photo.alt = `${student.name} placeholder photo`;
  const emailButton = document.getElementById('info-email-button');
  emailButton.hidden = status !== 2;
  emailButton.onclick = () => {
    const subject = encodeURIComponent(`Missed you in class, ${student.name}`);
    const body = encodeURIComponent(`Hi ${student.name},\n Missed you in class today!`);
    window.location.href = `mailto:${student.email}?subject=${subject}&body=${body}`;
  };
  const notesList = document.getElementById('info-notes');
  notesList.replaceChildren();
  student.notes.forEach(note => notesList.appendChild(createNoteItem(student, note)));
  const counts = student.attendance.reduce((result, record) => {
    if (record.status === 1) result.present++;
    if (record.status === 2) result.unexcused++;
    if (record.status === 3) result.excused++;
    return result;
  }, { present: 0, unexcused: 0, excused: 0 });
  const denominator = counts.present + counts.unexcused;
  const percentage = denominator === 0 ? 0 : Math.round((counts.present / denominator) * 100);
  document.getElementById('info-attendance').textContent =
    `${counts.present}/${denominator} (${percentage}%)`;
}

function createNoteItem(student, note) {
  const item = document.createElement('li');
  item.contentEditable = 'true';
  item.textContent = note;
  item.addEventListener('blur', () => {
    if (!item.textContent.trim()) item.remove();
    saveStudentNotes(student);
  });
  item.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const newItem = createNoteItem(student, '');
      item.after(newItem);
      newItem.focus();
      saveStudentNotes(student);
    }
  });
  return item;
}

async function saveStudentNotes(student) {
  const notesList = document.getElementById('info-notes');
  const notes = [...notesList.children]
    .map(item => item.textContent.trim())
    .filter(Boolean);
  try {
    const response = await fetch('/api/update-student-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: currentClassId, studentIndex: students.indexOf(student), notes })
    });
    if (!response.ok) throw new Error('Save failed');
    student.notes = notes;
  } catch (error) {
    notesList.classList.add('save-error');
    console.error(error);
  }
}

async function saveCell(cell, student, studentIndex, meetingIndex, suppliedRecord) {
  const currentRecord = suppliedRecord ?? {
    note: cell.textContent.trim(),
    status: Number(cell.dataset.status)
  };
  const record = {
    note: currentRecord.note,
    status: currentRecord.status
  };
  try {
    const response = await fetch('/api/update-note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: currentClassId, studentIndex, meetingIndex, ...record })
    });
    if (!response.ok) throw new Error('Save failed');
    student.attendance[meetingIndex] = record;
  } catch (error) {
    cell.classList.add('save-error');
    cell.title = 'Could not save this note';
    console.error(error);
  }
}

async function savePrompt(cell, meetingIndex) {
  if (cell.dataset.placeholder === 'true' && cell.dataset.dirty !== 'true') return;
  const prompt = cell.textContent.trim();
  try {
    const response = await fetch('/api/update-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: currentClassId, meetingIndex, prompt })
    });
    if (!response.ok) throw new Error('Save failed');
    while (prompts.length <= meetingIndex) prompts.push('');
    prompts[meetingIndex] = prompt;
    cell.dataset.placeholder = 'false';
  } catch (error) {
    cell.classList.add('save-error');
    console.error(error);
  }
}
