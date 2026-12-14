set(DEVICE "${CMAKE_CURRENT_LIST_DIR}/../../../../Device")
idf_component_register(
    SRCS "voice_bridge.c" "voice_adpcm.c" "bsp_voice_peer.c" "bsp_wifi_station.c" "port_voice_tcp.c" "${DEVICE}/src/voice_wire.c"
    INCLUDE_DIRS "." "${DEVICE}/inc"
    PRIV_REQUIRES esp_driver_spi esp_wifi esp_event esp_netif esp_hw_support nvs_flash lwip mbedtls esp_timer)
# A paired build keeps the generated key header in the private build directory only.
if(EXISTS "${CMAKE_BINARY_DIR}/voice_pair.h")
    target_include_directories(${COMPONENT_LIB} PRIVATE "${CMAKE_BINARY_DIR}")
    target_sources(${COMPONENT_LIB} PRIVATE "voice_discovery.c")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE VOICE_PAIRED_LAN=1)
endif()
set_source_files_properties("voice_adpcm.c" PROPERTIES COMPILE_OPTIONS "-O3")
