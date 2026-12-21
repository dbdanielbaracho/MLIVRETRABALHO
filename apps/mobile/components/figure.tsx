// Shared look of the master document screens (Figura 1): colors, bottom bar and bell.
import {useCallback,useState} from 'react';
import {Link,router,useFocusEffect,usePathname} from 'expo-router';
import {Pressable,StyleSheet,Text,View,type ViewStyle} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {apiUrl} from '../lib/api';

// Colors measured on docs/referencias/baseline-mobile-original.png.
export const FIG={
 purple:'#4B3BC4',purpleSoft:'#EEECFB',ink:'#14152B',text:'#3B3D52',muted:'#8A8C9C',border:'#ECECF3',card:'#FFFFFF',screen:'#FCFCFE',
 greenBg:'#E7F5EA',greenText:'#2F8A4A',green:'#3BA55C',starBg:'#FFF6DC',star:'#F2A73B',orange:'#E8833A',red:'#E5484D',
};
/** Screen root: keeps content below the status bar on Android (edge-to-edge) and iPhone. */
export function FigScreen({children,style}:{children:React.ReactNode;style?:ViewStyle}){const insets=useSafeAreaInsets();return <View style={[{flex:1,backgroundColor:FIG.screen,paddingTop:insets.top},style]}>{children}</View>;}
export type IconName=React.ComponentProps<typeof MaterialCommunityIcons>['name'];
export function Icon({name,size=22,color=FIG.purple}:{name:IconName;size?:number;color?:string}){return <MaterialCommunityIcons name={name} size={size} color={color}/>;}

/** Circled "$" used by "Ganhos" in the professional bar. */
function MoneyIcon({color,active}:{color:string;active:boolean}){return <View style={[s.money,{borderColor:color},active&&{backgroundColor:color}]}><MaterialCommunityIcons name="currency-usd" size={15} color={active?'#FFF':color}/></View>;}

type Tab={href:string;label:string;icon:IconName;activeIcon:IconName}|{href:string;label:string;money:true};
/** Bottom bar: 4 areas, purple icon and label on the current one; stays above the Android buttons. */
export function FigureTabBar({tabs,label,current}:{tabs:readonly Tab[];label:string;current?:string}){
 const routePath=usePathname(),insets=useSafeAreaInsets(),pathname=current??routePath;
 return <View style={[s.bar,{paddingBottom:Math.max(insets.bottom,8)}]} accessibilityLabel={label}>
  {tabs.map(tab=>{const active=pathname===tab.href,color=active?FIG.purple:FIG.muted;
   return <Link key={tab.href} href={tab.href as never} asChild><Pressable style={s.tab} accessibilityRole="tab" accessibilityState={{selected:active}} accessibilityLabel={tab.label}>
    {'money' in tab?<MoneyIcon color={color} active={active}/>:<MaterialCommunityIcons name={active?tab.activeIcon:tab.icon} size={25} color={color}/>}
    <Text style={[s.tabLabel,{color},active&&s.tabActive]}>{tab.label}</Text>
   </Pressable></Link>;})}
 </View>;
}

/** Bell with the red dot when there are unread notifications. */
export function NotificationBell({href,headers}:{href:string;headers:()=>Promise<Record<string,string>>}){
 const [unread,setUnread]=useState(false);
 useFocusEffect(useCallback(()=>{
  let active=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  void (async()=>{try{const h=await headers();if(!h.Authorization)return;const r=await fetch(apiUrl('/notifications/unread-count'),{headers:h,signal:controller.signal});const d=r.ok?await r.json():null;if(active)setUnread(typeof d?.count==='number'&&d.count>0);}catch{/* the bell still opens the list */}finally{clearTimeout(timer);}})();
  return ()=>{active=false;clearTimeout(timer);controller.abort();};
 },[headers]));
 return <Pressable accessibilityRole="button" accessibilityLabel={unread?'Notificações, há novas':'Notificações'} hitSlop={10} onPress={()=>router.push(href as never)}>
  <MaterialCommunityIcons name="bell-outline" size={26} color={FIG.ink}/>{unread?<View style={s.dot}/>:null}
 </Pressable>;
}

const s=StyleSheet.create({
 bar:{flexDirection:'row',backgroundColor:'#FFF',borderTopWidth:1,borderTopColor:FIG.border,paddingTop:8},
 tab:{flex:1,alignItems:'center',justifyContent:'center',gap:3,minHeight:48},
 tabLabel:{fontSize:11,fontWeight:'600'},tabActive:{fontWeight:'800'},
 money:{width:24,height:24,borderRadius:12,borderWidth:1.8,alignItems:'center',justifyContent:'center'},
 dot:{position:'absolute',right:1,top:1,width:9,height:9,borderRadius:5,backgroundColor:FIG.red,borderWidth:1.5,borderColor:'#FFF'},
});
