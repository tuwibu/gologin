package gologin

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// webGpuTemplate is the static WebGPU block of the GoLogin config, ported
// verbatim; it does not depend on the fingerprint.
const webGpuTemplate = `{
	"api": {
		"adapter": true,
		"compat": true,
		"context": true,
		"device": true,
		"gpu": true,
		"offscreen": true,
		"twoD": true
	},
	"supportedAdapters": {
		"fallback": null,
		"highPerformance": {
			"features": [
				"depth32float-stencil8",
				"rg11b10ufloat-renderable",
				"bgra8unorm-storage",
				"texture-formats-tier1",
				"texture-compression-bc",
				"dual-source-blending",
				"core-features-and-limits",
				"float32-filterable",
				"indirect-first-instance",
				"float32-blendable",
				"depth-clip-control",
				"texture-compression-bc-sliced-3d",
				"shader-f16",
				"clip-distances",
				"timestamp-query",
				"texture-formats-tier2",
				"primitive-index",
				"texture-component-swizzle",
				"subgroups"
			],
			"info": {
				"architecture": "gen-12lp",
				"description": "",
				"device": "",
				"isFallbackAdapter": false,
				"subgroupMinSize": 8,
				"vendor": "intel"
			},
			"limits": {
				"maxBindGroups": "4",
				"maxBindGroupsPlusVertexBuffers": "24",
				"maxBindingsPerBindGroup": "1000",
				"maxBufferSize": "2147483648",
				"maxColorAttachmentBytesPerSample": "128",
				"maxColorAttachments": "8",
				"maxComputeInvocationsPerWorkgroup": "1024",
				"maxComputeWorkgroupSizeX": "1024",
				"maxComputeWorkgroupSizeY": "1024",
				"maxComputeWorkgroupSizeZ": "64",
				"maxComputeWorkgroupStorageSize": "32768",
				"maxComputeWorkgroupsPerDimension": "65535",
				"maxDynamicStorageBuffersPerPipelineLayout": "8",
				"maxDynamicUniformBuffersPerPipelineLayout": "10",
				"maxInterStageShaderVariables": "28",
				"maxSampledTexturesPerShaderStage": "16",
				"maxSamplersPerShaderStage": "16",
				"maxStorageBufferBindingSize": "2147483644",
				"maxStorageBuffersPerShaderStage": "10",
				"maxStorageTexturesPerShaderStage": "8",
				"maxTextureArrayLayers": "2048",
				"maxTextureDimension1D": "16384",
				"maxTextureDimension2D": "16384",
				"maxTextureDimension3D": "2048",
				"maxUniformBufferBindingSize": "65536",
				"maxUniformBuffersPerShaderStage": "12",
				"maxVertexAttributes": "30",
				"maxVertexBufferArrayStride": "2048",
				"maxVertexBuffers": "8",
				"minStorageBufferOffsetAlignment": "256",
				"minUniformBufferOffsetAlignment": "256"
			},
			"textureFormatCapabilities": [
				"r8unorm",
				"r8snorm",
				"r8uint",
				"r8sint",
				"r16uint",
				"r16sint",
				"r16float",
				"rg8unorm",
				"rg8snorm",
				"rg8uint",
				"rg8sint",
				"r32uint",
				"r32sint",
				"r32float",
				"rg16uint",
				"rg16sint",
				"rg16float",
				"rgba8unorm",
				"rgba8unorm-srgb",
				"rgba8snorm",
				"rgba8uint",
				"rgba8sint",
				"bgra8unorm",
				"bgra8unorm-srgb",
				"rgb9e5ufloat",
				"rgb10a2unorm",
				"rg11b10ufloat",
				"rg32uint",
				"rg32sint",
				"rg32float",
				"rgba16uint",
				"rgba16sint",
				"rgba16float",
				"rgba32uint",
				"rgba32sint",
				"rgba32float",
				"stencil8",
				"depth16unorm",
				"depth24plus",
				"depth24plus-stencil8",
				"depth32float",
				"depth32float-stencil8",
				"bc1-rgba-unorm",
				"bc1-rgba-unorm-srgb",
				"bc2-rgba-unorm",
				"bc2-rgba-unorm-srgb",
				"bc3-rgba-unorm",
				"bc3-rgba-unorm-srgb",
				"bc4-r-unorm",
				"bc4-r-snorm",
				"bc5-rg-unorm",
				"bc5-rg-snorm",
				"bc6h-rgb-ufloat",
				"bc6h-rgb-float",
				"bc7-rgba-unorm",
				"bc7-rgba-unorm-srgb"
			]
		}
	}
}`

// BuildInput is everything needed to build a profile's gologin config
// locally from a server-generated fingerprint snapshot.
type BuildInput struct {
	Name, Version, ProfileID, UserID string
	FPRaw, FPValue                   json.RawMessage
	Proxy                            *ProxySpec // Mode: "http" (default) or "socks5"
	Timezone                         string
	Lat, Lon                         float64
	PublicIP                         string // proxy exit IP; empty → proxy host
	EnableWebRTC                     bool
}

// ErrBadFingerprint means the fingerprint snapshot lacks what the config needs.
var ErrBadFingerprint = errors.New("gologin: fingerprint snapshot incomplete")

const defaultWebglParams = `{"antialiasing":true,"extensions":[],"glCanvas":"webgl2","glParamValues":[],"shaiderPrecisionFormat":"highp/highp","supportedFunctions":[],"textureMaxAnisotropyExt":16}`

// BuildConfig produces the gologin config object Prepare consumes. Key names
// (including the misspelled getClientRectsNoice / shaiderPrecisionFormat /
// webglNoiceEnable) are what Orbita reads and must not be "fixed".
func BuildConfig(in BuildInput) (json.RawMessage, error) {
	var fp map[string]any
	if err := json.Unmarshal(in.FPRaw, &fp); err != nil {
		return nil, fmt.Errorf("%w: raw_data: %v", ErrBadFingerprint, err)
	}
	nav, ok := fp["navigator"].(map[string]any)
	if !ok {
		return nil, fmt.Errorf("%w: navigator missing", ErrBadFingerprint)
	}
	var val map[string]any
	if err := json.Unmarshal(in.FPValue, &val); err != nil {
		return nil, fmt.Errorf("%w: value: %v", ErrBadFingerprint, err)
	}

	screenW, screenH := 2560.0, 1440.0
	if res, _ := nav["resolution"].(string); res != "" {
		parts := strings.Split(res, "x")
		w, werr := strconv.ParseFloat(parts[0], 64)
		h, herr := 0.0, error(errors.New("no height"))
		if len(parts) > 1 {
			h, herr = strconv.ParseFloat(parts[1], 64)
		}
		if werr != nil || herr != nil {
			return nil, fmt.Errorf("%w: resolution %q", ErrBadFingerprint, res)
		}
		screenW, screenH = w, h
	}
	navLang, _ := nav["language"].(string)
	if navLang == "" {
		navLang = "en-US,en;q=0.9"
	}
	langs := strings.Split(navLang, ",")
	for i, l := range langs {
		langs[i] = strings.TrimSpace(strings.Split(l, ";")[0])
	}

	var deviceMemory any // NaN in the TS original serialises to null
	if m, ok := toFloat(nav["deviceMemory"]); ok {
		deviceMemory = m * 1024
	}
	dpr := 1.00000001
	if v, ok := toFloat(fp["devicePixelRatio"]); ok && v != 0 {
		dpr = v
	}
	glMeta, _ := fp["webGLMetadata"].(map[string]any)
	glVendor, _ := glMeta["vendor"].(string)
	glRenderer, _ := glMeta["renderer"].(string)

	var webglParams any = json.RawMessage(defaultWebglParams)
	if p, ok := fp["webglParams"]; ok && p != nil {
		webglParams = p
	}
	var webGpu any
	if err := json.Unmarshal([]byte(webGpuTemplate), &webGpu); err != nil {
		return nil, err
	}

	media, _ := val["mediaDevices"].(map[string]any)
	mediaCount := func(k string) any {
		if v, ok := toFloat(media[k]); ok && v != 0 {
			return v
		}
		return 1
	}
	uid, _ := media["uid"].(string)

	proxy := map[string]any{"mode": "none", "password": "", "username": ""}
	publicIP := ""
	if in.Proxy != nil && in.Proxy.Host != "" {
		schema := in.Proxy.Mode
		switch schema {
		case "":
			schema = "http"
		case "http", "socks5":
		default:
			return nil, fmt.Errorf("gologin: unsupported proxy schema %q", schema)
		}
		proxy = map[string]any{
			"mode":     "fixed_servers",
			"password": in.Proxy.Password,
			"schema":   schema,
			"server":   in.Proxy.address(),
			"username": in.Proxy.Username,
		}
		publicIP = in.Proxy.Host
		if in.PublicIP != "" {
			publicIP = in.PublicIP
		}
	}

	webrtcMode := "disabled"
	if in.EnableWebRTC {
		webrtcMode = "alerted"
	}

	cfg := map[string]any{
		"audioContext":              map[string]any{"enable": true, "noiseValue": val["audioContext"]},
		"canvasMode":                "off",
		"canvasNoise":               val["canvas"],
		"client_rects_noise_enable": false,
		"deviceMemory":              deviceMemory,
		"dns":                       "",
		"doNotTrack":                false, // TS sends null; Orbita expects a boolean
		"geoLocation":               map[string]any{"accuracy": 100, "latitude": in.Lat, "longitude": in.Lon, "mode": "prompt"},
		"getClientRectsNoice":       val["clientRects"],
		"get_client_rects_noise":    val["clientRects"],
		"hardwareConcurrency":       nav["hardwareConcurrency"],
		"icon":                      map[string]any{"avatar": map[string]any{"enabled": false, "windows_icons": map[string]any{"32": "32.png"}}},
		"is_m1":                     false,
		"langHeader":                navLang,
		"languages":                 strings.Join(langs, ","),
		"mediaDevices": map[string]any{
			"audioInputs":  mediaCount("audioInputs"),
			"audioOutputs": mediaCount("audioOutputs"),
			"enable":       true,
			"uid":          uid,
			"videoInputs":  mediaCount("videoInputs"),
		},
		"mobile": map[string]any{
			"device_scale_factor": dpr,
			"enable":              false,
			"height":              screenH,
			"width":               screenW,
		},
		"name":                      in.Name,
		"navigator":                 map[string]any{"max_touch_points": nav["maxTouchPoints"], "platform": nav["platform"]},
		"platform_version":          "15.0.0",
		"plugins":                   map[string]any{"all_enable": true, "flash_enable": true},
		"profile_id":                in.ProfileID,
		"proxy":                     proxy,
		"screenHeight":              screenH,
		"screenWidth":               screenW,
		"startupUrl":                "",
		"startup_urls":              []any{""},
		"storage":                   map[string]any{"enable": true},
		"timezone":                  map[string]any{"id": in.Timezone},
		"unpinable_extension_names": []any{"passwords-ext"},
		"userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" +
			in.Version + " Safari/537.36",
		"userId":       in.UserID,
		"userPlanName": "trial",
		"webGl":        map[string]any{"mode": true, "renderer": glRenderer, "vendor": glVendor},
		"webGpu":       webGpu,
		"webgl": map[string]any{"metadata": map[string]any{
			"mode": true, "renderer": glRenderer, "vendor": glVendor,
		}},
		"webglNoiceEnable":   false,
		"webglNoiseValue":    val["webgl"],
		"webglParams":        webglParams,
		"webgl_noice_enable": false,
		"webgl_noise_enable": false,
		"webgl_noise_value":  val["webgl"],
		"webrtc":             map[string]any{"enable": in.EnableWebRTC, "mode": webrtcMode, "should_fill_empty_ice_list": true},
		"webRTC": map[string]any{
			"customize": true, "enable": true, "enabled": true, "fillBasedOnIp": true,
			"isEmptyIceList": true, "localIpMasking": false, "localIps": []any{},
			"mode": "alerted", "publicIp": publicIP,
		},
	}
	return json.Marshal(cfg)
}

// toFloat reads a JSON number or numeric string (JS Number() semantics for
// the values the fingerprint carries).
func toFloat(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		return f, err == nil
	}
	return 0, false
}
