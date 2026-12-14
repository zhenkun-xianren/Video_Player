cmake_minimum_required(VERSION 3.22)
project(VoiceOpus C)
set(OPUS_ROOT "${CMAKE_CURRENT_LIST_DIR}/../esp32s3/components/voice_opus")
# Reuse exactly the portable source set from the ESP-IDF component.
file(STRINGS "${OPUS_ROOT}/CMakeLists.txt" OPUS_SRC REGEX "^    [a-zA-Z0-9_/]+[.]c$")
list(TRANSFORM OPUS_SRC STRIP)
list(TRANSFORM OPUS_SRC PREPEND "${OPUS_ROOT}/")
add_library(voice_opus SHARED ${OPUS_SRC})
target_include_directories(voice_opus PRIVATE "${OPUS_ROOT}" "${OPUS_ROOT}/include" "${OPUS_ROOT}/src"
    "${OPUS_ROOT}/celt" "${OPUS_ROOT}/silk" "${OPUS_ROOT}/silk/fixed")
target_compile_definitions(voice_opus PRIVATE OPUS_BUILD FIXED_POINT=1 DISABLE_FLOAT_API
    VAR_ARRAYS SMALL_FOOTPRINT USE_SMALL_DIV_TABLE PACKAGE_VERSION="1.5.2")
set_target_properties(voice_opus PROPERTIES PREFIX "" OUTPUT_NAME "voice_opus" C_STANDARD 11)
if(MINGW)
    target_compile_options(voice_opus PRIVATE -O2 -fno-strict-aliasing -Wno-stringop-overread)
    target_link_options(voice_opus PRIVATE -static-libgcc -Wl,--export-all-symbols)
endif()
install(TARGETS voice_opus RUNTIME DESTINATION .)
install(FILES "${OPUS_ROOT}/COPYING" DESTINATION . RENAME Opus-LICENSE.txt)
