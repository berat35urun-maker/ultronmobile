const { withEntitlementsPlist, withGradleProperties, withPodfile } = require('expo/config-plugins');

/**
 * - Yalnızca 16 bit WAV kullandığımız için sherpa paketinin FFmpeg (LGPL) kitaplıkları uygulamaya eklenmez.
 * - Yalnızca yerel bildirim kullandığımız için iOS uzak bildirim yetkisi kaldırılır.
 *   Bu eklenti app.json içinde expo-notifications'tan önce durmalıdır: önce yazılan mod en son çalışır.
 */
module.exports = (config) => {
  config = withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter((p) => p.key !== 'sherpaOnnxDisableFfmpeg');
    c.modResults.push({ type: 'property', key: 'sherpaOnnxDisableFfmpeg', value: 'true' });
    return c;
  });
  config = withEntitlementsPlist(config, (c) => {
    delete c.modResults['aps-environment'];
    return c;
  });
  return withPodfile(config, (c) => {
    const line = "ENV['SHERPA_ONNX_DISABLE_FFMPEG'] = '1'\n";
    if (!c.modResults.contents.includes(line)) c.modResults.contents = line + c.modResults.contents;
    return c;
  });
};
