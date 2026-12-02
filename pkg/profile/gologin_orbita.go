package profile

import (
	"net"
	"strconv"

	"gologin/internal/gologin"
	"gologin/pkg/proxy"
	"gologin/pkg/store"
)

// LaunchSpec is everything resolved for one launch before the gologin config
// is built: the stored profile plus what this launch decided around it.
type LaunchSpec struct {
	Profile    store.Profile
	Version    string           // resolved Orbita version
	Proxy      *proxy.ProxyInfo // nil = direct
	Geo        *proxy.GeoInfo   // looked up through Proxy
	UserID     string           // local user id
	ProfileDir string
}

// prepareGologin builds the gologin config locally from the stored
// fingerprint and the geo of this launch, then hands it to the kit, which
// picks the orbita model (>=147 encrypted service, older legacy Preferences)
// from the version. The returned Cleanup must run once the browser exits.
func prepareGologin(s LaunchSpec) (gologin.PrepareOutput, error) {
	spec := toGologinProxy(s.Proxy)
	in := gologin.BuildInput{
		Name:         s.Profile.Name,
		Version:      s.Version,
		ProfileID:    s.Profile.GLID,
		UserID:       s.UserID,
		FPRaw:        s.Profile.FpRaw,
		FPValue:      s.Profile.FpValue,
		Proxy:        spec,
		EnableWebRTC: s.Profile.EnableWebRTC,
	}
	if s.Geo != nil {
		in.Timezone = s.Geo.Timezone
		in.Lat, _ = strconv.ParseFloat(s.Geo.Lat, 64)
		in.Lon, _ = strconv.ParseFloat(s.Geo.Lon, 64)
		in.PublicIP = s.Geo.Query
	}
	raw, err := gologin.BuildConfig(in)
	if err != nil {
		return gologin.PrepareOutput{Cleanup: func() {}}, err
	}
	out, err := gologin.Prepare(gologin.PrepareInput{
		ProfileDir: s.ProfileDir,
		Version:    s.Version,
		RawConfig:  raw,
		ProfileID:  s.Profile.GLID,
		UserID:     s.UserID,
		Proxy:      spec,
	})
	if out.Cleanup == nil {
		out.Cleanup = func() {}
	}
	return out, err
}

// toGologinProxy maps the app proxy to the kit spec; an address without a
// parseable port is kept whole in Host so the kit writes it back unchanged.
func toGologinProxy(info *proxy.ProxyInfo) *gologin.ProxySpec {
	if info == nil || info.Address == "" {
		return nil
	}
	mode := info.Scheme
	if mode == "" {
		mode = proxy.SchemeHTTP
	}
	spec := &gologin.ProxySpec{Mode: mode, Host: info.Address, Username: info.Username, Password: info.Password}
	if host, port, err := net.SplitHostPort(info.Address); err == nil {
		if p, err := strconv.Atoi(port); err == nil {
			spec.Host, spec.Port = host, p
		}
	}
	return spec
}
