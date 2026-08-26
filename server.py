import json
from copy import deepcopy
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from datetime import datetime, timezone


BASE_DIR = Path(__file__).parent
REGISTRY_FILE = BASE_DIR / "classes.json"
LOG_LOCK = Lock()


def class_files(class_id):
    registry = json.loads(REGISTRY_FILE.read_text(encoding="utf-8"))
    class_info = next((item for item in registry if item["id"] == class_id), None)
    if class_info is None:
        raise ValueError("Unknown class")
    data_file = (BASE_DIR / class_info["data"]).resolve()
    if BASE_DIR not in data_file.parents:
        raise ValueError("Invalid class data path")
    return data_file, data_file.with_suffix(".json.log")


def log_snapshot(log_file, event, before, after):
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "event": event,
        "before": before,
        "after": after,
    }
    with LOG_LOCK, log_file.open("a", encoding="utf-8") as log:
        log.write(json.dumps(entry) + "\n")
        log.flush()


def restore_from_log(data_file, log_file):
    if not log_file.exists():
        return None

    for line in reversed(log_file.read_text(encoding="utf-8").splitlines()):
        try:
            snapshot = json.loads(line).get("after")
        except json.JSONDecodeError:
            continue
        if isinstance(snapshot, dict) and "students" in snapshot:
            data_file.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8")
            log_snapshot(log_file, "restore", None, snapshot)
            return snapshot
    return None


def load_data(data_file, log_file):
    if not data_file.exists():
        restored = restore_from_log(data_file, log_file)
        if restored is not None:
            return restored
        raise FileNotFoundError(data_file)
    return json.loads(data_file.read_text(encoding="utf-8"))


def write_data(data_file, data):
    temporary_file = data_file.with_suffix(".json.tmp")
    temporary_file.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    temporary_file.replace(data_file)


def persist_update(class_id, update):
    data_file, log_file = class_files(class_id)
    data = load_data(data_file, log_file)
    before = deepcopy(data)
    log_snapshot(log_file, "before_update", before, before)
    update(data)
    write_data(data_file, data)
    log_snapshot(log_file, "after_update", before, data)


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if self.path.endswith(".json"):
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        super().end_headers()

    def do_POST(self):
        if self.path == "/api/update-position":
            self.update_position()
            return
        if self.path == "/api/update-prompt":
            self.update_prompt()
            return
        if self.path == "/api/update-student-notes":
            self.update_student_notes()
            return
        if self.path != "/api/update-note":
            self.send_error(404)
            return

        length = int(self.headers.get("Content-Length", 0))
        try:
            request = json.loads(self.rfile.read(length))
            class_id = request["classId"]
            student_index = request["studentIndex"]
            meeting_index = request["meetingIndex"]
            note = request["note"]
            status = request["status"]
            if not isinstance(student_index, int) or not isinstance(meeting_index, int):
                raise ValueError
            if not isinstance(class_id, str):
                raise ValueError
            if not isinstance(note, str) or student_index < 0 or meeting_index < 0:
                raise ValueError
            if not isinstance(status, int) or status not in range(4):
                raise ValueError

            def update(data):
                student = data["students"][student_index]
                while len(student["attendance"]) <= meeting_index:
                    student["attendance"].append({"status": 0, "note": ""})
                student["attendance"][meeting_index]["note"] = note
                student["attendance"][meeting_index]["status"] = status

            persist_update(class_id, update)
        except (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError):
            self.send_error(400, "Invalid note update")
            return
        except OSError:
            self.send_error(500, "Could not read or write attendance data")
            return

        self.send_response(204)
        self.end_headers()

    def update_student_notes(self):
        length = int(self.headers.get("Content-Length", 0))
        try:
            request = json.loads(self.rfile.read(length))
            class_id = request["classId"]
            student_index = request["studentIndex"]
            notes = request["notes"]
            if not isinstance(class_id, str):
                raise ValueError
            if not isinstance(student_index, int) or student_index < 0:
                raise ValueError
            if not isinstance(notes, list) or not all(isinstance(note, str) for note in notes):
                raise ValueError

            def update(data):
                data["students"][student_index]["notes"] = notes

            persist_update(class_id, update)
        except (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError):
            self.send_error(400, "Invalid student notes update")
            return
        except OSError:
            self.send_error(500, "Could not read or write attendance data")
            return

        self.send_response(204)
        self.end_headers()

    def update_prompt(self):
        length = int(self.headers.get("Content-Length", 0))
        try:
            request = json.loads(self.rfile.read(length))
            class_id = request["classId"]
            meeting_index = request["meetingIndex"]
            prompt = request["prompt"]
            if not isinstance(class_id, str):
                raise ValueError
            if not isinstance(meeting_index, int) or meeting_index < 0:
                raise ValueError
            if not isinstance(prompt, str):
                raise ValueError

            def update(data):
                while len(data["prompts"]) <= meeting_index:
                    data["prompts"].append("")
                data["prompts"][meeting_index] = prompt

            persist_update(class_id, update)
        except (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError):
            self.send_error(400, "Invalid prompt update")
            return
        except OSError:
            self.send_error(500, "Could not read or write attendance data")
            return

        self.send_response(204)
        self.end_headers()

    def update_position(self):
        length = int(self.headers.get("Content-Length", 0))
        try:
            request = json.loads(self.rfile.read(length))
            class_id = request["classId"]
            student_index = request["studentIndex"]
            position = request["position"]
            if not isinstance(class_id, str):
                raise ValueError
            if not isinstance(student_index, int) or student_index < 0:
                raise ValueError
            if (not isinstance(position, list) or len(position) != 2 or
                    not all(isinstance(value, (int, float)) and 0 <= value <= 1 for value in position)):
                raise ValueError

            def update(data):
                data["students"][student_index]["position"] = position

            persist_update(class_id, update)
        except (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError):
            self.send_error(400, "Invalid position update")
            return
        except OSError:
            self.send_error(500, "Could not read or write attendance data")
            return

        self.send_response(204)
        self.end_headers()


if __name__ == "__main__":
    for class_info in json.loads(REGISTRY_FILE.read_text(encoding="utf-8")):
        data_file, log_file = class_files(class_info["id"])
        if data_file.exists():
            initial_data = load_data(data_file, log_file)
            log_snapshot(log_file, "startup", initial_data, initial_data)
        else:
            restore_from_log(data_file, log_file)
    server = ThreadingHTTPServer(("localhost", 5500), Handler)
    print("Serving attendance prototype at http://localhost:5500")
    server.serve_forever()
