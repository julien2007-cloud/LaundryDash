// Without this, the finished Android app closes as soon as it opens.
// The build removes code it thinks is unused, and since Android Gradle Plugin 9 it also removes
// the constructors that older libraries (Room and WorkManager here) only look up by name.
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withGradleProperties } = require('expo/config-plugins');

const PROPERTY = 'android.r8.strictFullModeForKeepRules';
const MARK = '# Laundry Express: keep what Android starts by name';
const RULES = `${MARK}
-keep class * extends androidx.room.RoomDatabase { void <init>(); }
-keep class * extends androidx.work.InputMerger { void <init>(); }
`;

module.exports = (config) => {
  config = withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key === PROPERTY));
    c.modResults.push({ type: 'property', key: PROPERTY, value: 'false' });
    return c;
  });
  return withDangerousMod(config, ['android', (c) => {
    const file = path.join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes(MARK)) fs.writeFileSync(file, `${text.trimEnd()}\n\n${RULES}`);
    return c;
  }]);
};
