import type { Brand } from '../types';
import { getMeta } from './meta';
import vjasLogo from '../../assets/vjas-logo.webp'; // About the developer
import logo from '../../assets/vseva-logo-420.png'; // 420 px copy of vseva-logo-removebg-preview.png (90 KB): same look, 14 KB

export const BRAND: Brand = {
  ...getMeta(import.meta.env),
  logo,
  logoFull: logo,
  logoPadded: true,
  partnerLogo: null, // the VSG logo is no longer printed on PDF exports
  designerLogo: vjasLogo,
};
