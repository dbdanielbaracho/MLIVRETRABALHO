import {FigureTabBar} from './figure';
// Company bar of the master document: Início · Trabalhos · Equipe · Conta.
const tabs=[
 {href:'/empresa-inicio',label:'Início',icon:'home-outline',activeIcon:'home'},
 {href:'/empresa',label:'Trabalhos',icon:'calendar-blank-outline',activeIcon:'calendar-blank'},
 {href:'/equipes',label:'Equipe',icon:'account-group-outline',activeIcon:'account-group'},
 {href:'/empresa-conta',label:'Conta',icon:'database-outline',activeIcon:'database'},
] as const;
/** `current` highlights an area from an inner screen. */
export function CompanyNav({current}:{current?:string}={}){return <FigureTabBar tabs={tabs} label="Navegação principal da empresa" current={current}/>;}
