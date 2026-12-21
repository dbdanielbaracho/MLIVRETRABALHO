import {FigureTabBar} from './figure';
// Professional bar of the master document: Início · Trabalhos · Ganhos · Perfil.
const tabs=[
 {href:'/profissional-inicio',label:'Início',icon:'home-outline',activeIcon:'home'},
 {href:'/trabalhos',label:'Trabalhos',icon:'calendar-blank-outline',activeIcon:'calendar-blank'},
 {href:'/ganhos',label:'Ganhos',money:true},
 {href:'/perfil',label:'Perfil',icon:'account-outline',activeIcon:'account'},
] as const;
/** `current` highlights an area from an inner screen (e.g. Dia do trabalho is inside Trabalhos). */
export function ProfessionalNav({current}:{current?:string}={}){return <FigureTabBar tabs={tabs} label="Navegação principal do profissional" current={current}/>;}
