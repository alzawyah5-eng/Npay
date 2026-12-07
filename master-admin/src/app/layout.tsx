import type { Metadata } from 'next';
import './style.css';
export const metadata:Metadata={title:'Npay | Master admin',description:'Npay administrator sign-in and agent management'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
