#pragma once
// requests.h: what Drey asks of drey-voice, one JSON object per line. Every length and every number is checked here,
// before the model sees it. Text that arrives is valid UTF-8: yyjson refuses anything else.

#include "yyjson.h"

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

namespace drey {

// Room for a voice in base64 or a text of which every byte is escaped.
constexpr size_t kLineBytes  = 64 * 1024;
constexpr size_t kTextBytes  = 4000;
constexpr size_t kVoiceValues = 2048;
constexpr size_t kVoiceBytes = kVoiceValues * sizeof(float);

enum class Ask { kNothing, kSay, kStop, kVoice };

struct Request {
    Ask                ask = Ask::kNothing;
    uint32_t           id  = 0;
    std::string        text;
    std::string        language;
    float              temperature = 0.0f;
    int64_t            seed        = 0;
    std::vector<float> voice;
};

inline int base64_value(char c) {
    if (c >= 'A' && c <= 'Z') {
        return c - 'A';
    }
    if (c >= 'a' && c <= 'z') {
        return c - 'a' + 26;
    }
    if (c >= '0' && c <= '9') {
        return c - '0' + 52;
    }
    return c == '+' ? 62 : c == '/' ? 63 : -1;
}

// Exactly `expected` bytes, padded as the standard says; anything else is refused.
inline bool from_base64(const char * in, size_t length, size_t expected, std::vector<unsigned char> & out) {
    out.clear();
    if (length != (expected + 2) / 3 * 4) {
        return false;
    }
    const size_t padding = (3 - expected % 3) % 3;
    out.reserve(expected + 2);
    for (size_t at = 0; at < length; at += 4) {
        uint32_t group = 0;
        for (size_t i = 0; i < 4; i++) {
            const bool padded = at + i >= length - padding;
            const int  value  = padded ? (in[at + i] == '=' ? 0 : -1) : base64_value(in[at + i]);
            if (value < 0) {
                return false;
            }
            group = (group << 6) | (uint32_t) value;
        }
        out.push_back((unsigned char) (group >> 16));
        out.push_back((unsigned char) ((group >> 8) & 0xFF));
        out.push_back((unsigned char) (group & 0xFF));
    }
    out.resize(expected);
    return true;
}

// The voice of a .spk file: 2048 little endian numbers, all of them finite.
inline bool read_voice(yyjson_val * value, std::vector<float> & voice) {
    std::vector<unsigned char> bytes;
    if (!yyjson_is_str(value) || !from_base64(yyjson_get_str(value), yyjson_get_len(value), kVoiceBytes, bytes)) {
        return false;
    }
    voice.resize(kVoiceValues);
    std::memcpy(voice.data(), bytes.data(), kVoiceBytes);
    for (float number : voice) {
        if (!std::isfinite(number)) {
            return false;
        }
    }
    return true;
}

// Control characters become spaces, and the signs that open a word of command for the model are pulled apart.
inline bool read_text(yyjson_val * value, std::string & text) {
    const char * from   = yyjson_get_str(value);
    const size_t length = yyjson_get_len(value);
    if (!from || length == 0 || length > kTextBytes) {
        return false;
    }
    text.clear();
    bool says = false;
    for (size_t i = 0; i < length; i++) {
        const unsigned char c = (unsigned char) from[i];
        if (c < 0x20 || c == 0x7F) {
            text += ' ';
            continue;
        }
        if (c == '|' && i > 0 && from[i - 1] == '<') {
            text += ' ';
        }
        says = says || c != ' ';
        text += (char) c;
    }
    return says;
}

inline bool read_id(yyjson_val * value, uint32_t & id) {
    if (!yyjson_is_uint(value) || yyjson_get_uint(value) == 0 || yyjson_get_uint(value) > UINT32_MAX) {
        return false;
    }
    id = (uint32_t) yyjson_get_uint(value);
    return true;
}

inline bool read_language(yyjson_val * value, std::string & language) {
    for (const char * known : { "german", "english", "auto" }) {
        if (yyjson_equals_str(value, known)) {
            language = known;
            return true;
        }
    }
    return false;
}

inline bool read_say(yyjson_val * root, Request & request) {
    yyjson_val * temperature = yyjson_obj_get(root, "temperature");
    yyjson_val * seed        = yyjson_obj_get(root, "seed");
    if (!read_text(yyjson_obj_get(root, "text"), request.text) ||
        !read_language(yyjson_obj_get(root, "language"), request.language) || !yyjson_is_num(temperature) ||
        !yyjson_is_uint(seed) || yyjson_get_uint(seed) > (uint64_t) INT64_MAX) {
        return false;
    }
    const double heat = yyjson_get_num(temperature);
    if (!(heat >= 0.0 && heat <= 2.0)) {
        return false;
    }
    request.temperature = (float) heat;
    request.seed        = (int64_t) yyjson_get_uint(seed);
    request.ask         = Ask::kSay;
    return true;
}

// Reads one line: {"voice": base64}, {"stop": id} or {"id", "text", "language", "temperature", "seed"}. False: it is
// none of them; request.id then names the sentence it was meant for, 0 when that cannot be read either.
inline bool read_request(const char * line, size_t length, Request & request) {
    request = Request();
    if (length == 0 || length > kLineBytes) {
        return false;
    }
    const std::unique_ptr<yyjson_doc, void (*)(yyjson_doc *)> doc(yyjson_read(line, length, YYJSON_READ_NOFLAG),
                                                                  yyjson_doc_free);
    yyjson_val * root = doc ? yyjson_doc_get_root(doc.get()) : nullptr;
    if (!yyjson_is_obj(root)) {
        return false;
    }
    if (yyjson_val * voice = yyjson_obj_get(root, "voice")) {
        if (!read_voice(voice, request.voice)) {
            return false;
        }
        request.ask = Ask::kVoice;
        return true;
    }
    if (yyjson_val * stop = yyjson_obj_get(root, "stop")) {
        if (!read_id(stop, request.id)) {
            return false;
        }
        request.ask = Ask::kStop;
        return true;
    }
    return read_id(yyjson_obj_get(root, "id"), request.id) && read_say(root, request);
}

}  // namespace drey
