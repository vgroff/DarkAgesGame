import { Variable, VariableComponent} from "./variable";
import { roundNumber } from '../utils'


export class TrendingVariable extends Variable {
    constructor(props) {
        super(props);

        this.timer = props.timer;
        if (!this.timer) {
            throw Error("TrendingVariable needs timer");
        }
        this.trendingRoundTo = props.trendingRoundTo;
        if (!this.trendingRoundTo) {
            throw Error("probably want this")
        }
        this.trendingSpeed = props.trendingSpeed;
        this.trendingUpSpeed = props.trendingUpSpeed;
        this.trendingDownSpeed = props.trendingDownSpeed;
        if (this.trendingSpeed === undefined && !(this.trendingDownSpeed !== undefined && this.trendingUpSpeed !== undefined)) {
            throw Error("TrendingVariable needs trending speed")
        }
        this.smallestTrend = props.smallestTrend;
        if (!this.smallestTrend) {
            throw Error("trending variable needs smallest trend")
        }
        this.currentlyTrendingTo = this.currentValue;
        this.timer.subscribe(() => {
            this.storeCurrentValue();
        });
        this.timerStartVal = this.timer.currentValue;
    }
    recalculate(reason='', indent) {
        super.recalculate(`trending - ${reason}`, indent, true);
        this.trend(indent);
    }
    trend(indent) {
        this.currentlyTrendingTo = roundNumber(this.currentValue, this.trendingRoundTo);
        if (this.trendingValueAtTurnStart === undefined || this.timerStartVal === undefined) {// || this.timer.currentValue === this.timerStartVal) {
            this.trendingValueAtTurnStart = this.currentlyTrendingTo; // Reset trending as many times as needed on the first turn its created
        }
        let speed;
        if (this.currentlyTrendingTo < this.trendingValueAtTurnStart) {
            speed = this.trendingDownSpeed ?? this.trendingSpeed;
        } else if (this.currentlyTrendingTo > this.trendingValueAtTurnStart) {
            speed = this.trendingUpSpeed ?? this.trendingSpeed;
        } else {
            speed = 1;
        }
        this.currentValue = speed*this.currentlyTrendingTo + (1 - speed)*this.trendingValueAtTurnStart;
        this.trendingChange = this.currentValue - this.trendingValueAtTurnStart;
        let textExpl = `Trending at speed:${speed} from ${roundNumber(this.trendingValueAtTurnStart, this.displayRound)} to ${roundNumber(this.currentValue, this.displayRound)} towards ${roundNumber(this.currentlyTrendingTo, this.displayRound)}`;
        if (this.explanations[this.explanations.length - 1].text !== textExpl) {
            this.explanations.push({"text": textExpl});
        }
        if (isNaN(this.currentValue)) {
            throw Error("nan");
        }
        this.currentValue = roundNumber(this.currentValue, this.trendingRoundTo) // Stops trending variables triggering too often
        if (Math.abs(this.currentValue - this.currentlyTrendingTo) < this.smallestTrend) {
            this.currentValue = this.currentlyTrendingTo;
        }
        this.explainTrend(speed);
        // Respect the depth guard: don't call subscribers if we're already deep in a recalculation chain
        if (this.currentDepth < 2) {
            this.callSubscribers(indent+1);
        }
    }
    /** The lines of the tooltip add up to the target, while the number shown is how far it gets today. So say that. */
    explainTrend(speed) {
        if (this.currentValue === this.currentlyTrendingTo) return;
        const round = value => roundNumber(value, this.displayRound);
        this.abridgedExplanations.push(
            { text: `Together these make ${round(this.currentlyTrendingTo)}, where it is heading` },
            { text: `Today it goes ${roundNumber(speed*100, 1)}% of the way there, from ${round(this.trendingValueAtTurnStart)} to ${round(this.currentValue)}` },
        );
    }
    storeCurrentValue() {
        this.trendingValueAtTurnStart = this.currentValue;
        this.recalculate('new turn', 0);
    }
    forceResetTrend() {
        super.recalculate('force reset', 0, true);
        this.trendingValueAtTurnStart = this.currentValue;
        this.recalculate('force reset', 0);       
    }
}

export class TrendingVariableComponent extends VariableComponent {
    render () {
        let trendingValue = 0;
        let extraStyle = {};
        let arrowChar = '→';
        if (this.variable) {
            trendingValue = parseFloat(this.variable.currentlyTrendingTo.toFixed(3));
            // From the value shown to the target, not the way it went today: once there it stays
            const toGo = this.variable.currentlyTrendingTo - this.variable.currentValue;
            const eps = Math.abs(this.variable.currentValue) * 0.0001;
            if (toGo < -eps) {
                extraStyle.color = 'red';
                arrowChar = '↓';
            } else if (toGo > eps) {
                extraStyle.color = 'green';
                arrowChar = '↑';
            }
        }
        return super.render([
            <span key={1}>{this.props.showMax && this.props.variable.max ? `/${this.props.variable.max.currentValue}` : ''}</span>,
            <span key={2} style={{ opacity: 0.7, fontSize: '0.85em' }}>{this.props.showTrending ? ` (${arrowChar}${trendingValue})` : ''}</span>,
        ], extraStyle);
    }
}

TrendingVariableComponent.defaultProps = {
    showTrending: true,
    showMax: true,
    // Variable props
    showName: true,
    showOwner: true,
    showBase: false,
    expanded: false
};