// Android's network rules. Release builds: TLS only, with the phone's own authorities. Debug builds may also use plain HTTP to
// localhost, which is this computer over the USB cable, and trust CircleUp's local authority if one is given. So does a release build with
// CIRCLEUP_LOCAL_RELEASE=1: it starts fast and needs no development server. It is for demonstrations only and must not be published.
const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const release = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`;
const debug = (hasAuthority) => `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <trust-anchors>
      <certificates src="system" />${hasAuthority ? '\n      <certificates src="@raw/circleup_dev_ca" />' : ""}
    </trust-anchors>
  </domain-config>
</network-security-config>
`;

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

module.exports = function withDevelopmentNetwork(config, { authority, isLocalRelease = false } = {}) {
  config = withAndroidManifest(config, (mod) => {
    mod.modResults.manifest.application[0].$["android:networkSecurityConfig"] = "@xml/circleup_network";
    return mod;
  });
  return withDangerousMod(config, ["android", (mod) => {
    const sources = path.join(mod.modRequest.platformProjectRoot, "app/src");
    write(path.join(sources, "main/res/xml/circleup_network.xml"), isLocalRelease ? debug(false) : release);
    write(path.join(sources, "debug/res/xml/circleup_network.xml"), debug(Boolean(authority)));
    const target = path.join(sources, "debug/res/raw/circleup_dev_ca.crt");
    fs.rmSync(target, { force: true });
    if (authority) {
      const text = fs.readFileSync(authority, "utf8");
      if (!text.includes("BEGIN CERTIFICATE") || text.includes("PRIVATE KEY")) throw new Error("CIRCLEUP_DEV_CA must be a certificate, without a key");
      write(target, text);
    }
    return mod;
  }]);
};
