import { MODULE_ORIGIN } from './config';

export const installImports = `
    const imports = Object.fromEntries(Object.entries(dependencies).map(([pkg, version]) =>
      [pkg, "${MODULE_ORIGIN}/" + pkg + "@" + version + (pkg === "react" ? "" : "?external=react")]));
    imports["react-dom/client"] = "${MODULE_ORIGIN}/react-dom@" + dependencies.react + "/client?external=react";
    const map = document.createElement("script");
    map.type = "importmap";
    map.textContent = JSON.stringify({imports});
    document.head.append(map);
`;
