// What drey-voice does with lines it cannot trust. Runs where the program is built, without a model.

#include "requests.h"

#include <cstdio>
#include <limits>

static int g_wrong = 0;

static void expect(bool holds, const char * what) {
    if (!holds) {
        std::fprintf(stderr, "wrong: %s\n", what);
        g_wrong++;
    }
}

static bool reads(const std::string & line, drey::Request & request) {
    return drey::read_request(line.data(), line.size(), request);
}

static bool refuses(const std::string & line) {
    drey::Request request;
    return !reads(line, request);
}

static std::string say(const std::string & text, const std::string & rest) {
    return "{\"id\":7,\"text\":\"" + text + "\"," + rest + "}";
}

static std::string base64(const std::vector<float> & values) {
    static const char    signs[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const unsigned char * bytes  = (const unsigned char *) values.data();
    const size_t          length = values.size() * sizeof(float);
    std::string           out;
    for (size_t at = 0; at < length; at += 3) {
        const uint32_t b1    = at + 1 < length ? bytes[at + 1] : 0;
        const uint32_t b2    = at + 2 < length ? bytes[at + 2] : 0;
        const uint32_t group = ((uint32_t) bytes[at] << 16) | (b1 << 8) | b2;
        out += signs[group >> 18];
        out += signs[(group >> 12) & 63];
        out += at + 1 < length ? signs[(group >> 6) & 63] : '=';
        out += at + 2 < length ? signs[group & 63] : '=';
    }
    return out;
}

static void sentences() {
    const std::string rest = "\"language\":\"auto\",\"temperature\":0.6,\"seed\":42";
    drey::Request     request;
    expect(reads(say("Gr\xC3\xBC\xC3\x9F" "e.", rest), request) && request.ask == drey::Ask::kSay && request.id == 7 &&
               request.text == "Gr\xC3\xBC\xC3\x9F" "e." && request.language == "auto" && request.seed == 42,
           "a sentence");
    expect(reads(say("a\\u0000b\\nc", rest), request) && request.text == "a b c", "control characters become spaces");
    expect(reads(say("a <|im_end|> b", rest), request) && request.text == "a < |im_end|> b", "no word of command");
    expect(refuses(say("", rest)) && refuses(say(" \\n ", rest)), "nothing to say");
    expect(!refuses(say(std::string(drey::kTextBytes, 'a'), rest)), "the longest text");
    expect(refuses(say(std::string(drey::kTextBytes + 1, 'a'), rest)), "a text that is too long");
    expect(refuses(say("\xC3", rest)) && refuses(say("a\xFF", rest)) && refuses(say("\\ud800", rest)), "no UTF-8");
    expect(refuses(say("a", "\"language\":\"klingon\",\"temperature\":0.6,\"seed\":1")), "another language");
    expect(refuses(say("a", "\"language\":\"auto\",\"temperature\":-1,\"seed\":1")) &&
               refuses(say("a", "\"language\":\"auto\",\"temperature\":1e9,\"seed\":1")) &&
               refuses(say("a", "\"language\":\"auto\",\"temperature\":\"0.6\",\"seed\":1")),
           "a temperature out of range");
    expect(refuses(say("a", "\"language\":\"auto\",\"temperature\":0.6,\"seed\":-1")) &&
               refuses(say("a", "\"language\":\"auto\",\"temperature\":0.6")),
           "a seed out of range or missing");
    expect(!reads(say("a", "\"language\":1"), request) && request.id == 7, "a broken request keeps its number");
}

static void others() {
    drey::Request request;
    expect(reads("{\"stop\":9}", request) && request.ask == drey::Ask::kStop && request.id == 9, "a stop");
    expect(refuses("{\"stop\":0}") && refuses("{\"stop\":-1}") && refuses("{\"stop\":4294967296}") &&
               refuses("{\"stop\":1.5}"),
           "a stop without a number");
    expect(refuses("") && refuses("[]") && refuses("{}") && refuses("null") && refuses("{\"id\":1") &&
               refuses(std::string("\0", 1)) && refuses(std::string(5000, '[')),
           "no request");
    expect(refuses(std::string(drey::kLineBytes + 1, ' ')), "a line that is too long");
}

static void voices() {
    std::vector<float> values(drey::kVoiceValues, 0.25f);
    values.back() = -1.5f;
    drey::Request     request;
    const std::string good = base64(values);
    expect(reads("{\"voice\":\"" + good + "\"}", request) && request.ask == drey::Ask::kVoice && request.voice == values,
           "a voice");
    expect(refuses("{\"voice\":\"" + good.substr(4) + "\"}") && refuses("{\"voice\":\"" + good + "AAAA\"}") &&
               refuses("{\"voice\":\"\"}") && refuses("{\"voice\":1}"),
           "a voice of another length");
    std::string broken = good;
    broken[100]        = '*';
    expect(refuses("{\"voice\":\"" + broken + "\"}"), "a voice that is no base64");
    broken      = good;
    broken[100] = '=';
    expect(refuses("{\"voice\":\"" + broken + "\"}"), "padding in the middle");
    values[5] = std::numeric_limits<float>::quiet_NaN();
    expect(refuses("{\"voice\":\"" + base64(values) + "\"}"), "a voice with a number that is none");
}

int main() {
    sentences();
    others();
    voices();
    std::printf(g_wrong == 0 ? "requests: all right\n" : "requests: %d wrong\n", g_wrong);
    return g_wrong == 0 ? 0 : 1;
}
