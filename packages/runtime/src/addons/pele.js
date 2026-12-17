import { render } from 'pele';

const addons = (globalThis.__DE_ADDONS__ = globalThis.__DE_ADDONS__ || {});
addons.pele = { render };
