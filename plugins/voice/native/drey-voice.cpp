// drey-voice: the model Qwen3-TTS for Drey alone, over the C interface of qwentts.cpp.
//
// It speaks with whoever started it and with nobody else: requests come in on standard input, sound goes out on
// standard output. It opens no port and no connection, and ends at once when its input closes. README.md beside this
// file has the protocol.

#include "qwen.h"
#include "requests.h"
#include "utf8.h"

#include "ggml-backend.h"

#include <atomic>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <exception>
#include <mutex>
#include <thread>

namespace {

enum Kind : uint32_t { kReady = 1, kSound = 2, kEnd = 3, kStopped = 4, kFailed = 5 };

enum Exit : int { kClosed = 0, kUsage = 2, kNoDevice = 3, kNoModel = 4, kBroken = 5 };

// More than Drey ever asks for ahead of time.
constexpr size_t kWaiting = 16;
// A sentence of n bytes ends after 6 s + n * 0.24 s of sound at the latest: the model does not always find an end.
constexpr int kFramesFirst   = 75;
constexpr int kFramesPerByte = 3;
constexpr int kFramesMost    = 2048;
// One step of the model is 80 ms of sound.
constexpr int64_t kSamplesPerFrame = 1920;

HANDLE g_out = INVALID_HANDLE_VALUE;

// Ends the process here and now, whatever its threads do. The system takes the graphics memory back.
[[noreturn]] void leave(int code) {
    TerminateProcess(GetCurrentProcess(), (UINT) code);
    std::abort();
}

bool write_all(const char * from, size_t length) {
    while (length > 0) {
        DWORD written = 0;
        if (!WriteFile(g_out, from, (DWORD) length, &written, nullptr) || written == 0) {
            return false;
        }
        from += written;
        length -= written;
    }
    return true;
}

// One frame: kind, id and length as 32 bit little endian numbers, then `length` bytes.
void send(Kind kind, uint32_t id, const void * content, size_t length) {
    static std::mutex                 one_at_a_time;
    const std::lock_guard<std::mutex> lock(one_at_a_time);
    const uint32_t                    head[3] = { (uint32_t) kind, id, (uint32_t) length };
    std::string                       frame((const char *) head, sizeof(head));
    frame.append((const char *) content, length);
    if (!write_all(frame.data(), frame.size())) {
        leave(kClosed);  // nobody reads any more
    }
}

void send(Kind kind, uint32_t id, const std::string & words = std::string()) {
    send(kind, id, words.data(), words.size());
}

// The sentences to come, and the one that is said now.
class Requests {
  public:
    void take(drey::Request & request) {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (request.ask == drey::Ask::kVoice) {
            voice_ = std::make_shared<const std::vector<float>>(std::move(request.voice));
        } else if (request.ask == drey::Ask::kStop) {
            stop(request.id);
        } else if (!voice_) {
            send(kFailed, request.id, "voice");
        } else if (waiting_.size() >= kWaiting) {
            send(kFailed, request.id, "busy");
        } else {
            waiting_.push_back({ std::move(request), voice_ });
            came_.notify_one();
        }
    }

    struct Sentence {
        drey::Request                             request;
        std::shared_ptr<const std::vector<float>> voice;
    };

    Sentence next() {
        std::unique_lock<std::mutex> lock(mutex_);
        said_ = 0;
        came_.wait(lock, [this] { return !waiting_.empty(); });
        Sentence sentence = std::move(waiting_.front());
        waiting_.pop_front();
        said_    = sentence.request.id;
        stopped_ = false;
        return sentence;
    }

    bool stopped() const { return stopped_; }

  private:
    // A stop for a sentence that has ended already means nothing.
    void stop(uint32_t id) {
        if (id == said_) {
            stopped_ = true;
        }
        for (auto it = waiting_.begin(); it != waiting_.end(); ++it) {
            if (it->request.id == id) {
                waiting_.erase(it);
                send(kStopped, id);
                return;
            }
        }
    }

    std::mutex                                mutex_;
    std::condition_variable                   came_;
    std::deque<Sentence>                      waiting_;
    std::shared_ptr<const std::vector<float>> voice_;
    uint32_t                                  said_ = 0;
    std::atomic<bool>                         stopped_{ false };
};

// Reads until the input closes, which ends the process: also while a model is loaded or a sentence is said.
void listen(Requests * requests) {
    const HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    std::string  pending;
    char         buffer[16 * 1024];
    for (;;) {
        DWORD got = 0;
        if (!ReadFile(in, buffer, sizeof(buffer), &got, nullptr) || got == 0) {
            leave(kClosed);
        }
        pending.append(buffer, got);
        size_t from = 0;
        for (size_t end; (end = pending.find('\n', from)) != std::string::npos; from = end + 1) {
            drey::Request request;
            if (drey::read_request(pending.data() + from, end - from, request)) {
                requests->take(request);
            } else {
                send(kFailed, request.id, "request");
            }
        }
        pending.erase(0, from);
        if (pending.size() > drey::kLineBytes) {
            leave(kBroken);
        }
    }
}

bool is_stopped(void * requests) {
    return ((const Requests *) requests)->stopped();
}

struct Saying {
    const Requests *     requests;
    uint32_t             id;
    std::vector<int16_t> samples;
    int64_t              said;  // samples in all
};

bool on_sound(const float * samples, int count, void * user_data) {
    Saying & saying = *(Saying *) user_data;
    if (saying.requests->stopped()) {
        return false;
    }
    if (count <= 0) {
        return true;
    }
    saying.samples.resize((size_t) count);
    for (size_t i = 0; i < (size_t) count; i++) {
        const float s     = std::isfinite(samples[i]) ? samples[i] : 0.0f;
        const float held  = s > 1.0f ? 1.0f : s < -1.0f ? -1.0f : s;
        saying.samples[i] = (int16_t) std::lround(held * 32767.0f);
    }
    saying.said += count;
    send(kSound, saying.id, saying.samples.data(), saying.samples.size() * sizeof(int16_t));
    return true;
}

void say(qt_context * model, Requests & requests, const Requests::Sentence & sentence) {
    const drey::Request & request = sentence.request;
    Saying                saying  = { &requests, request.id, {}, 0 };
    const int             wanted  = kFramesFirst + kFramesPerByte * (int) request.text.size();
    const int             frames  = wanted < kFramesMost ? wanted : kFramesMost;
    qt_tts_params         params;
    qt_tts_default_params(&params);
    params.text                  = request.text.c_str();
    params.lang                  = request.language.c_str();
    params.seed                  = request.seed;
    params.temperature           = request.temperature;
    params.subtalker_temperature = request.temperature;
    params.max_new_tokens        = frames;
    params.ref_spk_emb           = sentence.voice->data();
    params.ref_spk_dim           = (int) sentence.voice->size();
    params.cancel                = is_stopped;
    params.cancel_user_data      = &requests;
    params.on_chunk              = on_sound;
    params.on_chunk_user_data    = &saying;
    const qt_status status       = qt_synthesize(model, &params, nullptr);
    // The library calls it a success when the model found no end: it was cut off, or went on with noise.
    const bool endless = saying.said >= (frames - 1) * kSamplesPerFrame;
    if (status == QT_STATUS_OK && endless) {
        send(kFailed, request.id, "endless");
    } else if (status == QT_STATUS_OK) {
        send(kEnd, request.id);
    } else if (status == QT_STATUS_CANCELLED) {
        send(kStopped, request.id);
    } else {
        send(kFailed, request.id, "speech");
    }
}

// The name of a device as plain ASCII, so that the list and a later start mean the same letters.
std::string plain(const char * name) {
    std::string out;
    for (const char * c = name ? name : ""; *c && out.size() < 200; c++) {
        out += (*c >= 0x20 && *c < 0x7F) ? *c : '?';
    }
    return out;
}

const char * type_of(ggml_backend_dev_t device) {
    switch (ggml_backend_dev_type(device)) {
        case GGML_BACKEND_DEVICE_TYPE_GPU:
            return "gpu";
        case GGML_BACKEND_DEVICE_TYPE_IGPU:
            return "shared";
        case GGML_BACKEND_DEVICE_TYPE_CPU:
            return "cpu";
        default:
            return "other";
    }
}

int list_devices() {
    yyjson_mut_doc * doc  = yyjson_mut_doc_new(nullptr);
    yyjson_mut_val * root = yyjson_mut_obj(doc);
    yyjson_mut_doc_set_root(doc, root);
    yyjson_mut_obj_add_strcpy(doc, root, "version", qt_version());
    yyjson_mut_val * devices = yyjson_mut_obj_add_arr(doc, root, "devices");
    for (size_t i = 0; i < ggml_backend_dev_count(); i++) {
        ggml_backend_dev_t device = ggml_backend_dev_get(i);
        size_t             free   = 0;
        size_t             total  = 0;
        ggml_backend_dev_memory(device, &free, &total);
        yyjson_mut_val * entry = yyjson_mut_arr_add_obj(doc, devices);
        yyjson_mut_obj_add_strcpy(doc, entry, "name", plain(ggml_backend_dev_name(device)).c_str());
        yyjson_mut_obj_add_strcpy(doc, entry, "description", plain(ggml_backend_dev_description(device)).c_str());
        yyjson_mut_obj_add_str(doc, entry, "type", type_of(device));
        yyjson_mut_obj_add_uint(doc, entry, "total", (uint64_t) total);
        yyjson_mut_obj_add_uint(doc, entry, "free", (uint64_t) free);
    }
    size_t       length = 0;
    char *       json   = yyjson_mut_write(doc, YYJSON_WRITE_NOFLAG, &length);
    const bool   told   = json && write_all(json, length) && write_all("\n", 1);
    std::free(json);
    yyjson_mut_doc_free(doc);
    return told ? kClosed : kBroken;
}

// Two equal cards: the first of them.
ggml_backend_dev_t device_called(const std::string & description) {
    for (size_t i = 0; i < ggml_backend_dev_count(); i++) {
        ggml_backend_dev_t device = ggml_backend_dev_get(i);
        if (plain(ggml_backend_dev_description(device)) == description) {
            return device;
        }
    }
    return nullptr;
}

int speak(const char * model_path, const char * codec_path, const char * description) {
    static Requests requests;  // the listening thread lives as long as the process
    std::thread(listen, &requests).detach();
    ggml_backend_dev_t device = device_called(description);
    if (!device) {
        send(kFailed, 0, "device");
        return kNoDevice;
    }
    qt_init_params params;
    qt_init_default_params(&params);
    params.talker_path = model_path;
    params.codec_path  = codec_path;
    params.device      = ggml_backend_dev_name(device);
    qt_context * model = qt_init(&params);
    if (!model || std::strcmp(qt_model_type(model), "base") != 0) {
        send(kFailed, 0, "model");
        return kNoModel;
    }
    send(kReady, 0, plain(ggml_backend_dev_description(device)));
    for (;;) {
        say(model, requests, requests.next());
    }
}

// Nothing of a crash is shown or sent on: the memory holds a voice and what it said.
void quiet_crashes() {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    _set_abort_behavior(0, _WRITE_ABORT_MSG | _CALL_REPORTFAULT);
}

// Frames have an output of their own: whatever a library prints cannot fall between them.
bool take_output() {
    const HANDLE self = GetCurrentProcess();
    if (!DuplicateHandle(self, GetStdHandle(STD_OUTPUT_HANDLE), self, &g_out, 0, FALSE, DUPLICATE_SAME_ACCESS)) {
        return false;
    }
    return std::freopen("NUL", "w", stdout) != nullptr;
}

// ggml loads every ggml-*.dll of the program's folder, the current folder and GGML_BACKEND_PATH: only the first stays.
// The library of the graphics driver comes from Windows' own folder; without it there is no graphics card to use.
bool own_libraries_only() {
    wchar_t     path[32768];
    const DWORD length = GetModuleFileNameW(nullptr, path, 32768);
    wchar_t *   slash  = length > 0 && length < 32768 ? wcsrchr(path, L'\\') : nullptr;
    if (!slash) {
        return false;
    }
    *slash = L'\0';
    if (!SetCurrentDirectoryW(path) || !SetDllDirectoryW(L"")) {
        return false;
    }
    _putenv_s("GGML_BACKEND_PATH", "");
    if (!LoadLibraryExW(L"vulkan-1.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32)) {
        _putenv_s("GGML_DISABLE_VULKAN", "1");
    }
    return true;
}

int run(int argc, char ** argv) {
    if (argc == 2 && std::strcmp(argv[1], "--list") == 0) {
        return list_devices();
    }
    const char * model  = nullptr;
    const char * codec  = nullptr;
    const char * device = nullptr;
    for (int i = 1; i + 1 < argc; i += 2) {
        if (std::strcmp(argv[i], "--model") == 0) {
            model = argv[i + 1];
        } else if (std::strcmp(argv[i], "--codec") == 0) {
            codec = argv[i + 1];
        } else if (std::strcmp(argv[i], "--device") == 0) {
            device = argv[i + 1];
        }
    }
    if (argc != 7 || !model || !codec || !device) {
        std::fprintf(stderr, "drey-voice --list | --model <absolute path> --codec <absolute path> --device <description>\n");
        return kUsage;
    }
    return speak(model, codec, device);
}

}  // namespace

int main(int argc, char ** argv) {
    quiet_crashes();
    utf8_init(&argc, &argv);
    qt_log_set([](qt_log_level, const char *, void *) {}, nullptr);
    if (!take_output() || !own_libraries_only()) {
        leave(kBroken);
    }
    int code = kBroken;
    try {
        code = run(argc, argv);
    } catch (const std::exception &) {
        // the code says it
    }
    leave(code);
}
