# Taken in at the end of qwentts.cpp's own CMakeLists.txt (see README.md), so that its targets and settings hold here.

add_executable(drey-voice ${CMAKE_CURRENT_LIST_DIR}/drey-voice.cpp)
target_link_libraries(drey-voice PRIVATE qwen-core yyjson delayimp)
link_ggml_backends(drey-voice)
# Without a graphics driver there is no vulkan-1.dll: the program has to start all the same and say so. Every other
# library it needs is Windows' own and comes from Windows' own folder.
target_link_options(drey-voice PRIVATE /DELAYLOAD:vulkan-1.dll /DEPENDENTLOADFLAG:0x800)

add_executable(drey-voice-requests-test ${CMAKE_CURRENT_LIST_DIR}/requests-test.cpp)
target_link_libraries(drey-voice-requests-test PRIVATE yyjson)
