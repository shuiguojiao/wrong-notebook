import type { Souvenir } from '@/lib/companion/types';
import styles from './orange.module.css';

interface OrangeProps {
    pose: 'hello' | 'think' | 'yay' | 'journal';
    className?: string;
}

export function Orange({ pose, className }: OrangeProps) {
    return <span aria-hidden="true" className={`${styles.orange} ${styles[pose]} ${className ?? ''}`} />;
}

const drawings = {
    book: <>
        <g transform="rotate(-8 42 47)">
        <path d="M11 19Q11 14 16 14H62Q68 14 68 20V76H16Q11 76 11 71Z" fill="#94b3ff"/>
        <path d="M14 66H68V76H14Q7 72 14 66Z" fill="#fffdf7"/>
        <path d="M22 15V65M18 71H62" strokeWidth="1.7"/>
        <rect x="29" y="25" width="28" height="18" rx="3" fill="#fffdf7"/>
        <path d="M35 31H51M35 37H46" strokeWidth="1.5"/>
        </g>
        <g transform="rotate(25 66 48)">
        <rect x="60" y="11" width="12" height="57" rx="2" fill="#ffd568"/>
        <path d="M60 20H72V12Q72 9 69 9H63Q60 9 60 12Z" fill="#ff9777"/>
        <path d="M60 67H72L66 80Z" fill="#ffe6be"/>
        <path d="M66 74V78M66 26V62" strokeWidth="1.6"/>
        </g>
    </>,
    diary: <>
        <g transform="rotate(7 44 46)">
        <rect x="17" y="13" width="54" height="65" rx="7" fill="#78cabb"/>
        <path d="M18 71Q19 66 23 66H71V75Q71 79 67 79H22Q18 78 18 71Z" fill="#fffdf4"/>
        <path d="M28 14V65M24 72H61" strokeWidth="1.6"/>
        <path d="M48 69V82L53 79L58 82V69Z" fill="#ff8e71"/>
        <path d="M38 46Q36 41 41 39L45 34Q50 31 54 39Q62 44 56 49Q51 51 47 48Q40 51 38 46Z" fill="#fffefa" strokeWidth="1.8"/>
        <g fill="#fffefa" strokeWidth="1.8">
        <circle cx="36" cy="35" r="3"/>
        <circle cx="43" cy="28" r="3"/>
        <circle cx="52" cy="28" r="3"/>
        <circle cx="59" cy="35" r="3"/>
        </g>
        </g>
        <path d="M69 4L73 14L84 18L73 21L69 32L65 21L55 18L65 14Z" fill="#ffd054" strokeWidth="2"/>
    </>,
    flag: <>
        <ellipse cx="41" cy="72" rx="30" ry="7" fill="#bdd7a2"/>
        <g transform="rotate(-9 35 39)">
        <path d="M31 70L30 11" strokeWidth="4"/>
        <path d="M31 13Q45 8 54 17L76 30Q54 32 32 42Z" fill="#ffc426"/>
        <circle cx="30" cy="10" r="5" fill="#fea456"/>
        <path d="M37 17V35" stroke="#fff9e7" strokeDasharray="3 4"/>
        </g>
        <path d="M12 22L7 17M16 12L14 6M65 52L68 58L74 61L68 63L65 70L62 63L56 61L62 58Z" fill="#ffc345"/>
    </>,
    plant: <>
        <path d="M22 46H65L58 75Q56 80 43 80Q30 80 28 75Z" fill="#ffa68a"/>
        <rect x="18" y="40" width="52" height="12" rx="4" fill="#ffd4b6"/>
        <path d="M43 45Q45 27 50 25M43 43Q43 32 37 29"/>
        <path d="M41 32Q20 41 12 16Q37 12 41 32ZM46 29Q47 4 76 9Q73 33 46 29Z" fill="#74c7a5"/>
        <path d="M34 65Q44 72 54 65" strokeWidth="2"/>
    </>,
    plane: <>
        <path d="M7 37L80 10L62 70L40 56L28 74L26 49Z" fill="#a5c3ff"/>
        <path d="M8 37L80 10L27 49Z" fill="#edf3ff"/>
        <path d="M27 49L80 10L35 54L28 74Z" fill="#638cdc"/>
        <path d="M48 55L57 61" stroke="white"/>
        <path d="M7 57L2 61M62 12L60 6M12 68L5 76" stroke="#efa852"/>
    </>,
    star: <>
        <path d="M44 9L55 30L80 34L62 52L67 76L44 65L21 76L25 52L8 34L33 30Z" fill="#ffcf55"/>
        <path d="M35 41V45M53 41V45M39 51Q44 56 49 51"/>
    </>,

    apple: <>
        <path d="M44 28Q42 16 36 10" strokeWidth="4" />
        <path d="M43 21Q47 5 68 9Q61 26 43 21Z" fill="#8ad6a7" />
        <path d="M44 28C13 10 2 48 24 73Q32 80 44 74Q56 81 65 71C86 40 72 13 44 28Z" fill="#ff917c" />
        <path d="M23 43Q24 35 31 34" stroke="white" strokeWidth="5" />
    </>,
    pencil: <g transform="rotate(35 44 44)">
        <rect x="33" y="8" width="22" height="52" rx="3" fill="#ffce57" />
        <rect x="33" y="6" width="22" height="12" rx="3" fill="#ff947e" />
        <path d="M33 60H55L44 82Z" fill="#ffe7bc" />
        <path d="M44 24V54M44 74V81" strokeWidth="3" />
    </g>,
    sun: <>
        <path d="M44 4V12M44 76V84M4 44H12M76 44H84M16 16L22 22M66 66L72 72M16 72L22 66M66 22L72 16" strokeWidth="4" />
        <circle cx="44" cy="44" r="25" fill="#ffce57" />
        <path d="M32 40V43M56 40V43M38 50Q44 56 50 50" />
    </>,
};

interface KeepsakeProps { kind: Souvenir | 'diary'; className?: string }

export function Keepsake({ kind, className }: KeepsakeProps) {
    return <svg className={className} aria-hidden="true" viewBox="0 0 88 88" stroke="#283550" strokeWidth="2.5"
        strokeLinejoin="round" strokeLinecap="round" fill="none">{drawings[kind]}</svg>;
}
